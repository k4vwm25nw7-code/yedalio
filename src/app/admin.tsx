import { useEffect, useRef, useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';

import { BookingCard, BookingCardSkeleton } from '@/components/BookingCard';
import { Button } from '@/components/Button';
import { Enter } from '@/components/Enter';
import { ScreenShell } from '@/components/ScreenShell';
import { SignInPrompt } from '@/components/SignInPrompt';
import { EmptyState, ErrorState, LoadingState } from '@/components/States';
import { TutorCard, TutorCardSkeleton } from '@/components/TutorCard';
import { colors, fonts, radius, shadow, space, type } from '@/components/theme';
import { adminSetTutorStatus, listBookings, listPendingTutors, type Booking } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import type { Tutor, TutorStatus } from '@/lib/domain';

const fetchAdminData = () => Promise.all([listPendingTutors(), listBookings({})]);

const SUBTITLE = 'אישור מורים חדשים וכל ההזמנות';

function AdminSkeleton() {
  return (
    <LoadingState label="טוענים את עמוד הניהול">
      <View style={styles.list}>
        <TutorCardSkeleton />
        <BookingCardSkeleton />
        <BookingCardSkeleton />
      </View>
    </LoadingState>
  );
}

export default function Admin() {
  const { session, sessionVersion, role, roleLoading, loading } = useAuth();
  if (loading || (session && roleLoading)) {
    return (
      <ScreenShell title="ניהול" subtitle={SUBTITLE}>
        <AdminSkeleton />
      </ScreenShell>
    );
  }
  if (!session) {
    return (
      <ScreenShell title="ניהול" subtitle={SUBTITLE}>
        <SignInPrompt message="עמוד הניהול דורש התחברות." />
      </ScreenShell>
    );
  }
  if (role !== 'admin') {
    return (
      <ScreenShell title="ניהול" subtitle={SUBTITLE}>
        <EmptyState title="אין לך הרשאה לעמוד זה." />
      </ScreenShell>
    );
  }
  // Mounted only while the current user is a confirmed admin and keyed by session,
  // so losing the role, signing out or switching accounts discards all admin data.
  return <AdminPanel key={sessionVersion} />;
}

function SectionTitle({ title, count }: { title: string; count?: number }) {
  return (
    <View style={styles.sectionTitle}>
      <Text role="heading" aria-level={2} style={styles.sectionHeading}>
        {title}
      </Text>
      {count !== undefined ? (
        <View style={styles.count}>
          <Text style={styles.countText}>{count}</Text>
        </View>
      ) : null}
    </View>
  );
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
    <ScreenShell title="ניהול" subtitle={SUBTITLE}>
      {error ? <ErrorState message={error} onRetry={pending ? undefined : retry} /> : null}
      {!pending && !error ? <AdminSkeleton /> : null}
      {pending ? (
        <>
          <SectionTitle title="מורים ממתינים לאישור" count={pending.length} />
          {pending.length === 0 ? (
            <EmptyState title="אין מורים ממתינים." hint="מורים חדשים שנרשמים יופיעו כאן לאישור." />
          ) : null}
          {pending.map((t, i) => (
            <Enter key={t.id} index={i}>
              <View style={styles.pending}>
                <TutorCard tutor={t} />
                <View style={styles.decision}>
                  <View style={styles.flex}>
                    <Button title="אישור" onPress={() => decide(t.id, 'approved')} busy={busyId === t.id} block />
                  </View>
                  <View style={styles.flex}>
                    <Button
                      title="דחייה"
                      variant="destructive"
                      onPress={() => decide(t.id, 'rejected')}
                      disabled={busyId === t.id}
                      block
                    />
                  </View>
                </View>
              </View>
            </Enter>
          ))}
          <SectionTitle title="כל ההזמנות" count={bookings.length} />
          {bookings.length === 0 ? <EmptyState title="אין עדיין הזמנות." /> : null}
          <View style={styles.list}>
            {bookings.map((b, i) => (
              <Enter key={b.id} index={i}>
                <BookingCard booking={b} />
              </Enter>
            ))}
          </View>
        </>
      ) : null}
    </ScreenShell>
  );
}

const styles = StyleSheet.create({
  list: { gap: space.md },
  sectionTitle: { flexDirection: 'row', alignItems: 'center', gap: space.sm, marginTop: space.xs },
  sectionHeading: { ...type.heading, color: colors.text },
  count: {
    minWidth: 26,
    height: 26,
    paddingHorizontal: space.sm,
    borderRadius: radius.pill,
    backgroundColor: colors.primaryTint,
    alignItems: 'center',
    justifyContent: 'center',
  },
  countText: { ...type.caption, fontSize: 13, fontWeight: fonts.bold, color: colors.primary },
  pending: {
    gap: space.md,
    padding: space.md,
    borderRadius: radius.xl,
    backgroundColor: colors.surface,
    boxShadow: shadow.card,
  },
  decision: { flexDirection: 'row', gap: space.sm },
  flex: { flex: 1 },
});
