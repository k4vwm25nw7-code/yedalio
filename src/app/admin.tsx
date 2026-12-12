import { useEffect, useRef, useState } from 'react';
import { ScrollView, StyleSheet, Text, View } from 'react-native';

import { BookingCard } from '@/components/BookingCard';
import { Button } from '@/components/Button';
import { SignInPrompt } from '@/components/SignInPrompt';
import { EmptyState, ErrorState, LoadingState } from '@/components/States';
import { TutorCard } from '@/components/TutorCard';
import { ui } from '@/components/theme';
import { adminSetTutorStatus, listBookings, listPendingTutors, type Booking } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import type { Tutor, TutorStatus } from '@/lib/domain';

const fetchAdminData = () => Promise.all([listPendingTutors(), listBookings({})]);

export default function Admin() {
  const { session, sessionVersion, role, roleLoading, loading } = useAuth();
  if (loading) return null;
  if (!session) return <SignInPrompt message="עמוד הניהול דורש התחברות." />;
  if (roleLoading) return <LoadingState />;
  if (role !== 'admin') {
    return (
      <View style={ui.screen}>
        <Text style={ui.text}>אין לך הרשאה לעמוד זה.</Text>
      </View>
    );
  }
  // Mounted only while the current user is a confirmed admin and keyed by session,
  // so losing the role, signing out or switching accounts discards all admin data.
  return <AdminPanel key={sessionVersion} />;
}

function AdminPanel() {
  const [pending, setPending] = useState<Tutor[] | null>(null);
  const [bookings, setBookings] = useState<Booking[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);
  const mounted = useRef(true);

  const apply = ([tutors, all]: [Tutor[], Booking[]]) => {
    if (!mounted.current) return;
    setPending(tutors);
    setBookings(all);
  };

  useEffect(() => {
    mounted.current = true;
    fetchAdminData().then(apply, () => mounted.current && setError('הטעינה נכשלה'));
    return () => {
      mounted.current = false;
    };
  }, []);

  // Retry is offered only while the lists have not loaded.
  function retry() {
    setError(null);
    fetchAdminData().then(apply, () => mounted.current && setError('הטעינה נכשלה'));
  }

  async function decide(id: string, status: TutorStatus) {
    setBusyId(id);
    setError(null);
    try {
      await adminSetTutorStatus(id, status);
      apply(await fetchAdminData());
    } catch {
      if (mounted.current) setError('העדכון נכשל.');
    } finally {
      if (mounted.current) setBusyId(null);
    }
  }

  return (
    <ScrollView>
      <View style={ui.screen}>
        <Text style={ui.title}>ניהול</Text>
        {error ? <ErrorState message={error} onRetry={pending ? undefined : retry} /> : null}
        <Text style={ui.heading}>מורים ממתינים לאישור</Text>
        {!pending && !error ? <LoadingState /> : null}
        {pending?.length === 0 ? <EmptyState title="אין מורים ממתינים." /> : null}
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
