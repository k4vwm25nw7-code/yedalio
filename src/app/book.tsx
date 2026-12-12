import { Link, useLocalSearchParams } from 'expo-router';
import { useEffect, useState } from 'react';
import { ScrollView, StyleSheet, Text, View } from 'react-native';

import { Button } from '@/components/Button';
import { Field } from '@/components/Field';
import { SignInPrompt } from '@/components/SignInPrompt';
import { EmptyState, ErrorState, LoadingState } from '@/components/States';
import { colors, fonts, type, ui } from '@/components/theme';
import { bookSlot, getBooking, getLessonType, getTutor, rescheduleBooking, type BookingResult } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { NOTE_MAX, validateBooking, type LessonType, type Tutor } from '@/lib/domain';
import { formatDate, formatTimeRange } from '@/lib/format';

function BrowseLink() {
  return (
    <Link href="/" style={ui.link}>
      לחיפוש מורים
    </Link>
  );
}

function Notice({ message }: { message: string }) {
  return (
    <View style={ui.screen}>
      <Text style={ui.text}>{message}</Text>
      <BrowseLink />
    </View>
  );
}

// Server error text -> Hebrew. The slot may have been taken since it was shown.
function bookingError(message: string): string {
  if (/not available|bookings_no_overlap/.test(message)) return 'המועד כבר לא פנוי. חזרו לבחור מועד אחר.';
  if (/cancellation window/.test(message)) return 'עבר מועד הביטול, ולכן אי אפשר להעביר את השיעור.';
  return 'ההזמנה נכשלה. נסו שוב.';
}

export default function BookScreen() {
  const { type, start, reschedule } = useLocalSearchParams<{ type?: string; start?: string; reschedule?: string }>();
  const { session, role, roleLoading, loading } = useAuth();
  if (loading) return null;
  if (!session) return <SignInPrompt message="כדי להזמין שיעור יש להתחבר." />;
  if (roleLoading) return <LoadingState />;
  // Moving a lesson is allowed for its student, tutor or an admin (checked by the server).
  if (!reschedule && role !== 'student') return <Notice message="רק תלמידים יכולים להזמין שיעורים." />;
  // A new booking names its lesson type; a moved lesson keeps the one stored on the booking.
  if (!(reschedule || type) || !start || Number.isNaN(Date.parse(start))) return <Notice message="המועד לא נמצא." />;
  // Keyed by user and slot so a draft never carries over to another account or slot.
  return (
    <Book
      key={`${session.user.id}:${reschedule ? `move:${reschedule}` : type}:${start}`}
      typeId={reschedule ? undefined : type}
      rescheduleId={reschedule}
      start={new Date(start).toISOString()}
      isTutor={role === 'tutor'}
    />
  );
}

type Loaded = { lessonType: LessonType; tutor: Tutor };

// The lesson type a move would use: the one stored on the booking, which the
// reschedule_booking RPC reads. null if the booking is not visible or has none.
async function loadLessonType(typeId?: string, rescheduleId?: string): Promise<LessonType | null> {
  if (!rescheduleId) return typeId ? getLessonType(typeId) : null;
  const booking = await getBooking(rescheduleId);
  return booking?.lesson_type_id ? getLessonType(booking.lesson_type_id) : null;
}

function Book({
  typeId,
  rescheduleId,
  start,
  isTutor,
}: {
  typeId?: string;
  rescheduleId?: string;
  start: string;
  isTutor: boolean;
}) {
  const [data, setData] = useState<Loaded | null | undefined>(undefined);
  const [loadFailed, setLoadFailed] = useState(false);
  const [note, setNote] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<BookingResult | null>(null);

  useEffect(() => {
    let active = true;
    (async () => {
      const lessonType = await loadLessonType(typeId, rescheduleId);
      const tutor = lessonType ? await getTutor(lessonType.tutor_id) : null;
      return lessonType && tutor ? { lessonType, tutor } : null;
    })().then(
      (loaded) => active && setData(loaded),
      () => active && setLoadFailed(true),
    );
    return () => {
      active = false;
    };
  }, [typeId, rescheduleId]);

  if (result) {
    const backHref = rescheduleId && isTutor ? '/dashboard' : '/my-bookings';
    return (
      <View style={ui.screen}>
        <Text style={ui.success}>
          {result.booking_status === 'confirmed'
            ? 'השיעור נקבע! פרטי התשלום ויצירת הקשר מחכים בעמוד השיעורים.'
            : 'ההזמנה נשלחה וממתינה לאישור המורה.'}
        </Text>
        <Link href={backHref} style={ui.link}>
          {backHref === '/dashboard' ? 'ללוח המורה' : 'לשיעורים שלי'}
        </Link>
      </View>
    );
  }

  if (loadFailed) {
    return (
      <View style={ui.screen}>
        <ErrorState message="לא הצלחנו לטעון את פרטי השיעור. נסו שוב מאוחר יותר." />
        <BrowseLink />
      </View>
    );
  }
  if (data === undefined) return <LoadingState />;
  if (data === null) {
    return (
      <View style={ui.screen}>
        <EmptyState title="סוג השיעור לא נמצא." />
        <BrowseLink />
      </View>
    );
  }
  const { lessonType, tutor } = data;
  if (tutor.status !== 'approved') return <Notice message="המורה עדיין לא אושר/ה ולא ניתן להזמין אצלו/ה." />;
  const end = new Date(Date.parse(start) + lessonType.minutes * 60_000);

  async function submit() {
    const invalid = validateBooking({ note });
    setError(invalid);
    if (invalid) return;
    setBusy(true);
    try {
      setResult(rescheduleId ? await rescheduleBooking(rescheduleId, start) : await bookSlot(lessonType.id, start, note));
    } catch (e) {
      setError(bookingError(e instanceof Error ? e.message : ''));
    } finally {
      setBusy(false);
    }
  }

  return (
    <ScrollView>
      <View style={ui.screen}>
        <Text style={ui.title}>{rescheduleId ? 'העברת השיעור' : 'אישור הזמנה'}</Text>
        <View style={ui.card}>
          <Text style={ui.heading}>{tutor.display_name}</Text>
          <Text style={ui.text}>
            {lessonType.name} · {lessonType.minutes} דקות
          </Text>
          <Text style={styles.when}>
            {formatDate(start)}, {formatTimeRange(start, end)}
          </Text>
          <Text style={ui.muted}>שעון ישראל</Text>
          <Text style={styles.price}>₪{lessonType.price_ils}</Text>
        </View>
        <Text style={ui.muted}>
          {tutor.auto_confirm ? 'השיעור ייקבע מיד.' : 'המורה יאשר/תאשר את ההזמנה.'} ביטול או העברה עד{' '}
          {tutor.cancel_window_hours} שעות לפני השיעור. התשלום ישירות למורה ב-PayBox או Bit, אחרי האישור.
        </Text>
        {rescheduleId ? null : (
          <Field
            label="הודעה למורה (לא חובה)"
            value={note}
            onChangeText={setNote}
            multiline
            maxLength={NOTE_MAX}
            placeholder="נושא השיעור, כיתה, מה חשוב לך"
            hint={`${note.trim().length}/${NOTE_MAX}`}
          />
        )}
        {error ? <Text style={ui.error}>{error}</Text> : null}
        <Button title={rescheduleId ? 'העברה למועד הזה' : 'הזמנת השיעור'} onPress={submit} busy={busy} />
      </View>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  when: { ...type.body, fontSize: 17, fontWeight: fonts.medium, color: colors.text },
  price: { ...type.heading, color: colors.primary },
});
