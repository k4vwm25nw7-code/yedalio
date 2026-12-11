import { Link, useLocalSearchParams } from 'expo-router';
import { useEffect, useState } from 'react';
import { ScrollView, Text, View } from 'react-native';

import { Button } from '@/components/Button';
import { Field } from '@/components/Field';
import { SignInPrompt } from '@/components/SignInPrompt';
import { ui } from '@/components/theme';
import { createBooking, getTutor } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { NOTE_MAX, parseDateTime, validateBooking, type Tutor } from '@/lib/domain';

export default function BookScreen() {
  const { id } = useLocalSearchParams<{ id?: string }>();
  const { session, loading } = useAuth();
  if (loading) return null;
  if (!session) return <SignInPrompt message="כדי לשלוח בקשה לשיעור יש להתחבר." />;
  if (!id) {
    return (
      <View style={ui.screen}>
        <Text style={ui.text}>המורה לא נמצא/ה.</Text>
      </View>
    );
  }
  // Keyed by user and tutor so a draft never carries over to another account
  // or another tutor.
  const userId = session.user.id;
  return <Book key={`${userId}:${id}`} userId={userId} tutorId={id} />;
}

function Book({ userId, tutorId }: { userId: string; tutorId: string }) {
  const [tutor, setTutor] = useState<Tutor | null>(null);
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
      () => active && setTutor(null),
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

  return (
    <ScrollView>
      <View style={ui.screen}>
        <Text style={ui.title}>בקשה לשיעור{tutor ? ` עם ${tutor.display_name}` : ''}</Text>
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
