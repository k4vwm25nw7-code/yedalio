import { Link, router, useFocusEffect } from 'expo-router';
import { useCallback, useRef, useState } from 'react';
import { ScrollView, StyleSheet, Text, View } from 'react-native';

import { BookingCard } from '@/components/BookingCard';
import { Button } from '@/components/Button';
import { Chip } from '@/components/Chip';
import { SignInPrompt } from '@/components/SignInPrompt';
import { SlotPicker } from '@/components/SlotPicker';
import { EmptyState, ErrorState, LoadingState } from '@/components/States';
import { WeekCalendar } from '@/components/WeekCalendar';
import { ui } from '@/components/theme';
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

export default function Dashboard() {
  const { session, loading } = useAuth();
  if (loading) return null;
  if (!session) return <SignInPrompt message="כדי לראות את לוח המורה יש להתחבר." />;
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
    return loadError ? (
      <View style={ui.screen}>
        <ErrorState message={loadError} />
      </View>
    ) : (
      <LoadingState />
    );
  }
  const { tutor, bookings, calendar } = data;
  const today = jerusalemDay(clock);
  const selectedDay = chosenDay ?? today;
  if (!tutor) {
    return (
      <View style={ui.screen}>
        <EmptyState title="עדיין אין לך פרופיל מורה." />
        <Link href="/become-tutor" style={ui.link}>
          הצטרפות כמורה
        </Link>
      </View>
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
            <Button title="ביטול" variant="danger" onPress={() => respond(b.id, 'cancelled')} disabled={busyId === b.id} />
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

  return (
    <ScrollView>
      <View style={ui.screen}>
        <Text style={ui.title}>לוח מורה</Text>
        <Text style={ui.muted}>{STATUS_COPY[tutor.status]}</Text>
        <Link href="/availability" style={ui.link}>
          שעות פעילות, ימי חופש וסוגי שיעורים
        </Link>
        {loadError ? <ErrorState message={loadError} /> : null}
        {error ? <Text style={ui.error}>{error}</Text> : null}

        {pending.length > 0 ? (
          <>
            <Text style={ui.heading}>ממתינות לאישור ({pending.length})</Text>
            {pending.map((b) => (
              <BookingCard key={b.id} booking={b} showTutor={false}>
                {actions(b, false)}
              </BookingCard>
            ))}
          </>
        ) : null}

        <View style={styles.toolbar}>
          <View style={ui.row}>
            <Chip label="שבוע" selected={view === 'week'} onPress={() => setView('week')} />
            <Chip label="יום" selected={view === 'day'} onPress={() => setView('day')} />
          </View>
          <View style={ui.row}>
            <Button
              title="הקודם"
              variant="secondary"
              onPress={() => setChosenDay(addDays(selectedDay, view === 'week' ? -7 : -1))}
            />
            <Button title="היום" variant="secondary" onPress={() => setChosenDay(today)} />
            <Button
              title="הבא"
              variant="secondary"
              onPress={() => setChosenDay(addDays(selectedDay, view === 'week' ? 7 : 1))}
            />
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
          <>
            <Text style={ui.heading}>{formatDayLabel(selectedDay)}</Text>
            {dayBookings.length === 0 ? <EmptyState title="אין שיעורים ביום הזה." /> : null}
            {dayBookings.map((b) => (
              <BookingCard key={b.id} booking={b} showTutor={false}>
                {actions(b)}
              </BookingCard>
            ))}
          </>
        )}
      </View>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  toolbar: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 8 },
});
