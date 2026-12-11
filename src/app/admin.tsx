import { useEffect, useState } from 'react';
import { ActivityIndicator, ScrollView, StyleSheet, Text, View } from 'react-native';

import { BookingCard } from '@/components/BookingCard';
import { Button } from '@/components/Button';
import { SignInPrompt } from '@/components/SignInPrompt';
import { TutorCard } from '@/components/TutorCard';
import { ui } from '@/components/theme';
import { adminSetTutorStatus, listBookings, listPendingTutors, type Booking } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import type { Tutor, TutorStatus } from '@/lib/domain';

const fetchAdminData = () => Promise.all([listPendingTutors(), listBookings({})]);

export default function Admin() {
  const { session, role, loading } = useAuth();
  const isAdmin = role === 'admin';
  const [pending, setPending] = useState<Tutor[] | null>(null);
  const [bookings, setBookings] = useState<Booking[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);

  const apply = ([tutors, all]: [Tutor[], Booking[]]) => {
    setPending(tutors);
    setBookings(all);
  };

  useEffect(() => {
    if (isAdmin) fetchAdminData().then(apply, () => setError('הטעינה נכשלה'));
  }, [isAdmin]);

  if (loading) return null;
  if (!session) return <SignInPrompt message="עמוד הניהול דורש התחברות." />;
  if (!isAdmin) {
    return (
      <View style={ui.screen}>
        <Text style={ui.text}>אין לך הרשאה לעמוד זה.</Text>
      </View>
    );
  }

  async function decide(id: string, status: TutorStatus) {
    setBusyId(id);
    setError(null);
    try {
      await adminSetTutorStatus(id, status);
      apply(await fetchAdminData());
    } catch {
      setError('העדכון נכשל.');
    } finally {
      setBusyId(null);
    }
  }

  return (
    <ScrollView>
      <View style={ui.screen}>
        <Text style={ui.title}>ניהול</Text>
        {error ? <Text style={ui.error}>{error}</Text> : null}
        <Text style={ui.heading}>מורים ממתינים לאישור</Text>
        {!pending ? <ActivityIndicator /> : null}
        {pending?.length === 0 ? <Text style={ui.muted}>אין מורים ממתינים.</Text> : null}
        {pending?.map((t) => (
          <View key={t.id} style={styles.pending}>
            <TutorCard tutor={t} />
            <View style={ui.row}>
              <Button title="אישור" onPress={() => decide(t.id, 'approved')} busy={busyId === t.id} />
              <Button
                title="דחייה"
                variant="danger"
                onPress={() => decide(t.id, 'rejected')}
                disabled={busyId === t.id}
              />
            </View>
          </View>
        ))}
        <Text style={ui.heading}>כל ההזמנות ({bookings.length})</Text>
        {bookings.map((b) => (
          <BookingCard key={b.id} booking={b} />
        ))}
      </View>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  pending: { gap: 8 },
});
