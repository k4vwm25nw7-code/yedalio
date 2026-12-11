import { Link, useLocalSearchParams } from 'expo-router';
import { useEffect, useState } from 'react';
import { ActivityIndicator, ScrollView, StyleSheet, Text, View } from 'react-native';

import { Button } from '@/components/Button';
import { Field } from '@/components/Field';
import { SignInPrompt } from '@/components/SignInPrompt';
import { ui } from '@/components/theme';
import { createBooking, getTutor } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { NOTE_MAX, parseDateTime, validateBooking, type Tutor } from '@/lib/domain';

function Notice({ message }: { message: string }) {
  return (
    <View style={ui.screen}>
      <Text style={ui.text}>{message}</Text>
      <Link href="/" style={ui.link}>
        לחיפוש מורים
      </Link>
    </View>
  );
}

export default function BookScreen() {
  const { id } = useLocalSearchParams<{ id?: string }>();
  const { session, role, roleLoading, loading } = useAuth();
  if (loading) return null;
  if (!session) return <SignInPrompt message="כדי לשלוח בקשה לשיעור יש להתחבר." />;
  if (roleLoading) return <ActivityIndicator style={styles.loading} />;
  if (role !== 'student') return <Notice message="רק תלמידים יכולים לשלוח בקשות לשיעור." />;
  if (!id) return <Notice message="המורה לא נמצא/ה." />;
  // Keyed by user and tutor so a draft never carries over to another account
  // or another tutor.
  const userId = session.user.id;
  return <Book key={`${userId}:${id}`} userId={userId} tutorId={id} />;
}

function Book({ userId, tutorId }: { userId: string; tutorId: string }) {
  const [tutor, setTutor] = useState<Tutor | null | undefined>(undefined);
  const [loadFailed, setLoadFailed] = useState(false);
  const [date, setDate] = useState('');
  const [time, setTime] = useState('');
  const [note, setNote] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [sent, setSent] = useState(false);

  useEffect(() => {
    let active = true;
    getTutor(tutorId).then(
      (t) => active && setTutor(t),
      () => active && setLoadFailed(true),
    );
    return () => {
      active = false;
    };
  }, [tutorId]);

  if (sent) {
    return (
      <View style={ui.screen}>
        <Text style={ui.success}>הבקשה נשלחה! נעדכן כאן כשהמורה יגיב/תגיב.</Text>
        <Link href="/my-bookings" style={ui.link}>
          להזמנות שלי
        </Link>
      </View>
    );
  }

  async function submit() {
    const startsAt = parseDateTime(date, time);
    const invalid = validateBooking({ startsAt, note });
    setError(invalid);
    if (invalid || !startsAt) return;
    setBusy(true);
    try {
      await createBooking({ studentId: userId, tutorId, startsAt, note });
      setSent(true);
    } catch {
      setError('שליחת הבקשה נכשלה. נסו שוב.');
    } finally {
      setBusy(false);
    }
  }

  if (loadFailed) return <Notice message="לא הצלחנו לטעון את פרטי המורה. נסו שוב מאוחר יותר." />;
  if (tutor === undefined) return <ActivityIndicator style={styles.loading} />;
  if (tutor === null) return <Notice message="המורה לא נמצא/ה." />;
  if (tutor.status !== 'approved') return <Notice message="המורה עדיין לא אושר/ה ולא ניתן לשלוח אליו/ה בקשה." />;

  return (
    <ScrollView>
      <View style={ui.screen}>
        <Text style={ui.title}>בקשה לשיעור עם {tutor.display_name}</Text>
        <Field label="תאריך" value={date} onChangeText={setDate} placeholder="YYYY-MM-DD" hint="בפורמט שנה-חודש-יום" />
        <Field label="שעה" value={time} onChangeText={setTime} placeholder="HH:MM" />
        <Field
          label="הודעה קצרה למורה"
          value={note}
          onChangeText={setNote}
          multiline
          maxLength={NOTE_MAX}
          placeholder="נושא השיעור, כיתה, מה חשוב לך"
          hint={`${note.trim().length}/${NOTE_MAX}`}
        />
        {error ? <Text style={ui.error}>{error}</Text> : null}
        <Button title="שליחת בקשה" onPress={submit} busy={busy} />
      </View>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  loading: { marginTop: 32 },
});
