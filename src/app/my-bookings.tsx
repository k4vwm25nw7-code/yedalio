import { router, useFocusEffect } from 'expo-router';
import { useCallback, useRef, useState } from 'react';
import { Linking, ScrollView, StyleSheet, Text, View } from 'react-native';

import { BookingCard } from '@/components/BookingCard';
import { Button } from '@/components/Button';
import { Chip } from '@/components/Chip';
import { Field } from '@/components/Field';
import { SignInPrompt } from '@/components/SignInPrompt';
import { SlotPicker } from '@/components/SlotPicker';
import { EmptyState, ErrorState, LoadingState } from '@/components/States';
import { ui } from '@/components/theme';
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
  normalizePaymentUrl,
  REVIEW_MAX,
  type Tutor,
} from '@/lib/domain';
import { useNow } from '@/lib/useNow';

export default function MyBookings() {
  const { session, loading } = useAuth();
  if (loading) return null;
  if (!session) return <SignInPrompt message="כדי לראות את השיעורים שלך יש להתחבר." />;
  // Keyed by user so switching accounts drops the previous user's private data.
  return <StudentBookings key={session.user.id} userId={session.user.id} />;
}

type Data = {
  bookings: Booking[];
  contacts: Record<string, TutorPrivate>;
  reviewed: Set<string>;
};

async function fetchData(userId: string): Promise<Data> {
  const [bookings, reviewed] = await Promise.all([listBookings({ studentId: userId }), listReviewedTutorIds()]);
  const confirmedTutors = [...new Set(bookings.filter((b) => b.status === 'confirmed').map((b) => b.tutor_id))];
  const privs = await listTutorPrivate(confirmedTutors);
  return {
    bookings,
    contacts: Object.fromEntries(privs.map((p) => [p.tutor_id, p])),
    reviewed: new Set(reviewed),
  };
}

function Contact({ contact }: { contact: TutorPrivate }) {
  // Stored links can bypass the form, so only render allow-listed hosts.
  const payment = normalizePaymentUrl(contact.payment_url);
  const paymentUrl = 'url' in payment ? payment.url : null;
  return (
    <View style={styles.block}>
      <Text style={ui.text}>תשלום וקשר עם המורה:</Text>
      {paymentUrl ? (
        <Text style={ui.link} onPress={() => Linking.openURL(paymentUrl)}>
          לתשלום ב-PayBox / Bit
        </Text>
      ) : null}
      {contact.phone ? (
        <Text style={ui.link} onPress={() => Linking.openURL(`tel:${contact.phone}`)}>
          {contact.phone}
        </Text>
      ) : null}
      {contact.email ? (
        <Text style={ui.link} onPress={() => Linking.openURL(`mailto:${contact.email}`)}>
          {contact.email}
        </Text>
      ) : null}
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
    <View style={styles.block}>
      <Text style={ui.text}>איך היה השיעור?</Text>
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

function StudentBookings({ userId }: { userId: string }) {
  const [data, setData] = useState<Data | null>(null);
  // Fetch failures (retryable via reload) apart from failed actions.
  const [loadError, setLoadError] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  // Only the newest fetch (focus or reload) may update data or the load error.
  const latest = useRef(0);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [moving, setMoving] = useState<Moving | null>(null);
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
    return loadErrorState ? <View style={ui.screen}>{loadErrorState}</View> : <LoadingState />;
  }

  const { bookings, contacts, reviewed } = data;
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

  return (
    <ScrollView>
      <View style={ui.screen}>
        <Text style={ui.title}>השיעורים שלי</Text>
        {loadErrorState}
        {error ? <Text style={ui.error}>{error}</Text> : null}

        <Text style={ui.heading}>שיעורים קרובים</Text>
        {upcoming.length === 0 ? <EmptyState title="אין שיעורים קרובים." /> : null}
        {upcoming.map((b) => {
          const changeable = canStudentCancel(b.starts_at, b.cancel_window_hours, now);
          const contact = b.status === 'confirmed' ? contacts[b.tutor_id] : undefined;
          // The picker shows only while the booking can still be moved (live clock).
          const pickerOpen = changeable && moving?.booking.id === b.id;
          const lessonType = pickerOpen ? moving.calendar.lessonTypes.find((t) => t.id === b.lesson_type_id) : undefined;
          return (
            <BookingCard key={b.id} booking={b}>
              {contact ? <Contact contact={contact} /> : null}
              <View style={ui.row}>
                <Button
                  title="ביטול"
                  variant="danger"
                  onPress={() => cancel(b.id)}
                  disabled={!changeable || busyId === b.id}
                />
                {b.lesson_type_id ? (
                  <Button
                    title={pickerOpen ? 'סגירה' : 'העברה'}
                    variant="secondary"
                    onPress={() => startMoving(b)}
                    disabled={!changeable}
                    busy={busyId === b.id}
                  />
                ) : null}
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
                  onSelect={(start) =>
                    router.push({ pathname: '/book', params: { start, reschedule: b.id } })
                  }
                />
              ) : null}
            </BookingCard>
          );
        })}

        <Text style={ui.heading}>שיעורים קודמים</Text>
        {past.length === 0 ? <EmptyState title="אין עדיין שיעורים קודמים." /> : null}
        {past.map((b) => {
          // Confirmed lessons keep payment and contact details after they end.
          const contact = b.status === 'confirmed' ? contacts[b.tutor_id] : undefined;
          return (
            <BookingCard key={b.id} booking={b}>
              {contact ? <Contact contact={contact} /> : null}
              {reviewOn.has(b.id) ? <ReviewForm tutorId={b.tutor_id} userId={userId} onReviewed={() => markReviewed(b.tutor_id)} /> : null}
            </BookingCard>
          );
        })}
      </View>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  block: { gap: 6, marginTop: 4 },
});
