import { Link } from 'expo-router';
import { useEffect, useState } from 'react';
import { ActivityIndicator, ScrollView, StyleSheet, Text, View } from 'react-native';

import { BookingCard } from '@/components/BookingCard';
import { Button } from '@/components/Button';
import { SignInPrompt } from '@/components/SignInPrompt';
import { ui } from '@/components/theme';
import { getTutor, listBookings, setBookingStatus, type Booking } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { canTransition, type BookingStatus, type Tutor } from '@/lib/domain';

const STATUS_COPY = {
  pending: 'הפרופיל ממתין לאישור מנהל.',
  approved: 'הפרופיל מאושר ומוצג בחיפוש.',
  rejected: 'הפרופיל לא אושר.',
} as const;

const fetchData = (tutorId: string) => Promise.all([getTutor(tutorId), listBookings({ tutorId })]);

export default function Dashboard() {
  const { session, loading } = useAuth();
  if (loading) return null;
  if (!session) return <SignInPrompt message="כדי לראות את לוח המורה יש להתחבר." />;
  // Keyed by user so switching accounts drops the previous user's private data.
  return <TutorDashboard key={session.user.id} userId={session.user.id} />;
}

function TutorDashboard({ userId }: { userId: string }) {
  const [tutor, setTutor] = useState<Tutor | null | undefined>(undefined);
  const [bookings, setBookings] = useState<Booking[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);

  const apply = ([me, list]: [Tutor | null, Booking[]]) => {
    setTutor(me);
    setBookings(list);
  };

  useEffect(() => {
    let active = true;
    fetchData(userId).then(
      (data) => active && apply(data),
      () => active && setError('לא הצלחנו לטעון את הבקשות'),
    );
    return () => {
      active = false;
    };
  }, [userId]);
  if (tutor === undefined) return error ? <Text style={[ui.error, styles.pad]}>{error}</Text> : <ActivityIndicator style={styles.pad} />;
  if (tutor === null) {
    return (
      <View style={ui.screen}>
        <Text style={ui.text}>עדיין אין לך פרופיל מורה.</Text>
        <Link href="/become-tutor" style={ui.link}>
          הצטרפות כמורה
        </Link>
      </View>
    );
  }

  async function respond(id: string, status: BookingStatus) {
    setBusyId(id);
    setError(null);
    try {
      await setBookingStatus(id, status);
      apply(await fetchData(userId));
    } catch {
      setError('העדכון נכשל. נסו שוב.');
    } finally {
      setBusyId(null);
    }
  }

  return (
    <ScrollView>
      <View style={ui.screen}>
        <Text style={ui.title}>לוח מורה</Text>
        <Text style={ui.muted}>{STATUS_COPY[tutor.status]}</Text>
        <Text style={ui.heading}>בקשות לשיעורים</Text>
        {error ? <Text style={ui.error}>{error}</Text> : null}
        {bookings.length === 0 ? <Text style={ui.muted}>אין בקשות עדיין.</Text> : null}
        {bookings.map((b) => (
          <BookingCard key={b.id} booking={b} showTutor={false}>
            {canTransition(b.status, 'accepted') ? (
              <View style={ui.row}>
                <Button title="אישור" onPress={() => respond(b.id, 'accepted')} busy={busyId === b.id} />
                <Button
                  title="דחייה"
                  variant="secondary"
                  onPress={() => respond(b.id, 'declined')}
                  disabled={busyId === b.id}
                />
              </View>
            ) : null}
          </BookingCard>
        ))}
      </View>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  pad: { margin: 16 },
});
