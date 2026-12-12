import { router, useFocusEffect } from 'expo-router';
import { useCallback, useRef, useState, type ReactNode } from 'react';
import { StyleSheet, Text, View } from 'react-native';

import { BookingCard, BookingCardSkeleton } from '@/components/BookingCard';
import { Button } from '@/components/Button';
import { Enter } from '@/components/Enter';
import { LinkCard } from '@/components/LinkCard';
import { PressableScale } from '@/components/PressableScale';
import { ScreenShell } from '@/components/ScreenShell';
import { Banner } from '@/components/Section';
import { Segmented } from '@/components/Segmented';
import { SignInPrompt } from '@/components/SignInPrompt';
import { Skeleton, useShimmer } from '@/components/Skeleton';
import { SlotPicker } from '@/components/SlotPicker';
import { EmptyState, ErrorState, LoadingState } from '@/components/States';
import { WeekCalendar } from '@/components/WeekCalendar';
import { colors, radius, space, type, ui } from '@/components/theme';
import { getCalendar, getTutor, listBookings, setBookingStatus, type Booking, type Calendar } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import {
  ACTIVE_STATUSES,
  addDays,
  canTransition,
  jerusalemDay,
  weekdayOf,
  type BookingStatus,
  type Tutor,
} from '@/lib/domain';
import { formatDayLabel } from '@/lib/format';
import { useNow } from '@/lib/useNow';

const STATUS_COPY = {
  pending: 'הפרופיל ממתין לאישור מנהל.',
  approved: 'הפרופיל מאושר ומוצג בחיפוש.',
  rejected: 'הפרופיל לא אושר.',
} as const;

type Data = { tutor: Tutor | null; bookings: Booking[]; calendar: Calendar };

async function fetchData(tutorId: string): Promise<Data> {
  const [tutor, bookings, calendar] = await Promise.all([
    getTutor(tutorId),
    listBookings({ tutorId }),
    getCalendar(tutorId),
  ]);
  return { tutor, bookings, calendar };
}

function Shell({ subtitle, children }: { subtitle?: string; children: ReactNode }) {
  return (
    <ScreenShell title="לוח מורה" subtitle={subtitle}>
      {children}
    </ScreenShell>
  );
}

// Same footprint as the availability link, a pending card and the week grid.
function DashboardSkeleton() {
  const shimmer = useShimmer();
  return (
    <LoadingState label="טוענים את היומן">
      <Skeleton shimmer={shimmer} style={styles.skeletonLink} />
      <BookingCardSkeleton />
      <Skeleton shimmer={shimmer} style={styles.skeletonWeek} />
    </LoadingState>
  );
}

// Heading above a list of lessons.
function ListTitle({ children }: { children: string }) {
  return (
    <Text role="heading" aria-level={2} style={styles.listTitle}>
      {children}
    </Text>
  );
}

export default function Dashboard() {
  const { session, loading } = useAuth();
  if (loading) {
    return (
      <Shell>
        <DashboardSkeleton />
      </Shell>
    );
  }
  if (!session) {
    return (
      <Shell>
        <SignInPrompt message="כדי לראות את לוח המורה יש להתחבר." />
      </Shell>
    );
  }
  // Keyed by user so switching accounts drops the previous user's private data.
  return <TutorDashboard key={session.user.id} userId={session.user.id} />;
}

function TutorDashboard({ userId }: { userId: string }) {
  const [data, setData] = useState<Data | null>(null);
  const [view, setView] = useState<'day' | 'week'>('week');
  // null means today; set by navigation.
  const [chosenDay, setChosenDay] = useState<string | null>(null);
  // Fetch failures apart from failed actions.
  const [loadError, setLoadError] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  // Only the newest fetch may update data or the load error.
  const latest = useRef(0);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [movingId, setMovingId] = useState<string | null>(null);
  const clock = useNow();

  // Refetch on every focus, e.g. after rescheduling on /book; an open slot
  // picker closes because its booking may have moved.
  useFocusEffect(
    useCallback(() => {
      const request = ++latest.current;
      setMovingId(null);
      fetchData(userId).then(
        (loaded) => {
          if (request !== latest.current) return;
          setData(loaded);
          setLoadError(null);
        },
        () => request === latest.current && setLoadError('לא הצלחנו לטעון את היומן'),
      );
      return () => {
        latest.current++;
      };
    }, [userId]),
  );

  if (!data || !clock) {
    return <Shell>{loadError ? <ErrorState message={loadError} /> : <DashboardSkeleton />}</Shell>;
  }
  const { tutor, bookings, calendar } = data;
  const today = jerusalemDay(clock);
  const selectedDay = chosenDay ?? today;
  if (!tutor) {
    return (
      <Shell>
        <EmptyState
          title="עדיין אין לך פרופיל מורה."
          hint="ממלאים פרופיל, ואחרי אישור מנהל תלמידים יכולים לקבוע אצלך שיעורים."
          action={{ title: 'הצטרפות כמורה', onPress: () => router.push('/become-tutor'), primary: true }}
        />
      </Shell>
    );
  }

  const weekStart = addDays(selectedDay, -weekdayOf(selectedDay));
  const now = clock.getTime();
  const pending = bookings.filter((b) => b.status === 'pending' && Date.parse(b.starts_at) > now);
  const dayBookings = bookings.filter((b) => jerusalemDay(new Date(b.starts_at)) === selectedDay);

  async function respond(id: string, status: BookingStatus) {
    setBusyId(id);
    setError(null);
    try {
      await setBookingStatus(id, status);
      const request = ++latest.current;
      const loaded = await fetchData(userId);
      if (request === latest.current) {
        setData(loaded);
        setLoadError(null);
      }
    } catch {
      setError('העדכון נכשל. נסו שוב.');
    } finally {
      setBusyId(null);
    }
  }

  // The pending list offers only confirm/decline, so a booking's slot picker
  // opens in one place.
  const actions = (b: Booking, full = true) => {
    const upcoming = full && Date.parse(b.starts_at) > now;
    const movable = upcoming && ACTIVE_STATUSES.includes(b.status) && b.lesson_type_id;
    const lessonType = calendar.lessonTypes.find((t) => t.id === b.lesson_type_id);
    return (
      <>
        <View style={ui.row}>
          {canTransition(b.status, 'confirmed') ? (
            <Button title="אישור" onPress={() => respond(b.id, 'confirmed')} busy={busyId === b.id} />
          ) : null}
          {canTransition(b.status, 'declined') ? (
            <Button
              title="דחייה"
              variant="secondary"
              onPress={() => respond(b.id, 'declined')}
              disabled={busyId === b.id}
            />
          ) : null}
          {full && canTransition(b.status, 'cancelled') ? (
            <Button title="ביטול" variant="destructive" onPress={() => respond(b.id, 'cancelled')} disabled={busyId === b.id} />
          ) : null}
          {movable && lessonType ? (
            <Button
              title={movingId === b.id ? 'סגירה' : 'העברה'}
              variant="secondary"
              onPress={() => setMovingId(movingId === b.id ? null : b.id)}
            />
          ) : null}
        </View>
        {movingId === b.id && lessonType ? (
          <SlotPicker
            tutorId={tutor.id}
            settings={tutor}
            lessonType={lessonType}
            rules={calendar.rules}
            timeOff={calendar.timeOff}
            excludeStart={b.starts_at}
            onSelect={(start) =>
              router.push({ pathname: '/book', params: { start, reschedule: b.id } })
            }
          />
        ) : null}
      </>
    );
  };

  const step = view === 'week' ? 7 : 1;

  return (
    <Shell subtitle={STATUS_COPY[tutor.status]}>
      <LinkCard
        title="זמינות ויומן"
        hint="שעות פעילות, ימי חופש וסוגי שיעורים"
        onPress={() => router.push('/availability')}
      />
      {loadError ? <ErrorState message={loadError} /> : null}
      {error ? <Banner tone="danger" message={error} /> : null}

      {pending.length > 0 ? (
        <View style={styles.list}>
          <ListTitle>{`ממתינות לאישור (${pending.length})`}</ListTitle>
          {pending.map((b, i) => (
            <Enter key={b.id} index={i}>
              <BookingCard booking={b} showTutor={false}>
                {actions(b, false)}
              </BookingCard>
            </Enter>
          ))}
        </View>
      ) : null}

      <View style={styles.toolbar}>
        <Segmented
          label="תצוגה"
          size="compact"
          options={[
            { value: 'week', label: 'שבוע' },
            { value: 'day', label: 'יום' },
          ]}
          value={view}
          onChange={setView}
        />
        <View style={styles.pager}>
          <PagerButton label="הקודם" onPress={() => setChosenDay(addDays(selectedDay, -step))} />
          <PagerButton label="היום" onPress={() => setChosenDay(today)} />
          <PagerButton label="הבא" onPress={() => setChosenDay(addDays(selectedDay, step))} />
        </View>
      </View>

      {view === 'week' ? (
        <WeekCalendar
          weekStart={weekStart}
          today={today}
          bookings={bookings}
          onSelectDay={(day) => {
            setChosenDay(day);
            setView('day');
          }}
        />
      ) : (
        <View style={styles.list}>
          <ListTitle>{formatDayLabel(selectedDay)}</ListTitle>
          {dayBookings.length === 0 ? <EmptyState title="אין שיעורים ביום הזה." /> : null}
          {dayBookings.map((b, i) => (
            <Enter key={b.id} index={i}>
              <BookingCard booking={b} showTutor={false}>
                {actions(b)}
              </BookingCard>
            </Enter>
          ))}
        </View>
      )}
    </Shell>
  );
}

function PagerButton({ label, onPress }: { label: string; onPress: () => void }) {
  return (
    <PressableScale accessibilityRole="button" onPress={onPress} style={styles.pagerButton}>
      <Text style={styles.pagerLabel}>{label}</Text>
    </PressableScale>
  );
}

const styles = StyleSheet.create({
  list: { gap: space.md },
  listTitle: { ...type.heading, color: colors.text },
  toolbar: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: space.sm },
  pager: {
    flexDirection: 'row',
    padding: 3,
    gap: 2,
    borderRadius: radius.pill,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surface,
  },
  pagerButton: {
    minHeight: 38,
    paddingHorizontal: space.md,
    borderRadius: radius.pill,
    alignItems: 'center',
    justifyContent: 'center',
  },
  pagerLabel: { ...type.label, color: colors.primary },
  skeletonLink: { height: 64, borderRadius: radius.xl },
  skeletonWeek: { height: 360, borderRadius: radius.xl },
});
