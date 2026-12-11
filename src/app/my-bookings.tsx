import { useEffect, useState } from 'react';
import { ActivityIndicator, Linking, ScrollView, StyleSheet, Text, View } from 'react-native';

import { BookingCard } from '@/components/BookingCard';
import { SignInPrompt } from '@/components/SignInPrompt';
import { ui } from '@/components/theme';
import { listBookings, listTutorPrivate, type Booking, type TutorPrivate } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { normalizePaymentUrl } from '@/lib/domain';

export default function MyBookings() {
  const { session, loading } = useAuth();
  if (loading) return null;
  if (!session) return <SignInPrompt message="כדי לראות את ההזמנות שלך יש להתחבר." />;
  // Keyed by user so switching accounts drops the previous user's private data.
  return <StudentBookings key={session.user.id} userId={session.user.id} />;
}

function StudentBookings({ userId }: { userId: string }) {
  const [bookings, setBookings] = useState<Booking[] | null>(null);
  const [contacts, setContacts] = useState<Record<string, TutorPrivate>>({});
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    (async () => {
      const list = await listBookings({ studentId: userId });
      const acceptedTutors = [...new Set(list.filter((b) => b.status === 'accepted').map((b) => b.tutor_id))];
      const privs = await listTutorPrivate(acceptedTutors);
      if (!active) return;
      setContacts(Object.fromEntries(privs.map((p) => [p.tutor_id, p])));
      setBookings(list);
    })().catch(() => active && setError('לא הצלחנו לטעון את ההזמנות'));
    return () => {
      active = false;
    };
  }, [userId]);

  return (
    <ScrollView>
      <View style={ui.screen}>
        <Text style={ui.title}>ההזמנות שלי</Text>
        {error ? <Text style={ui.error}>{error}</Text> : null}
        {!bookings && !error ? <ActivityIndicator /> : null}
        {bookings?.length === 0 ? <Text style={ui.muted}>עדיין לא שלחת בקשות.</Text> : null}
        {bookings?.map((b) => {
          const contact = b.status === 'accepted' ? contacts[b.tutor_id] : undefined;
          // Stored links can bypass the form, so only render allow-listed hosts.
          const payment = contact ? normalizePaymentUrl(contact.payment_url) : null;
          const paymentUrl = payment && 'url' in payment ? payment.url : null;
          return (
            <BookingCard key={b.id} booking={b}>
              {contact ? (
                <View style={styles.contact}>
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
              ) : null}
            </BookingCard>
          );
        })}
      </View>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  contact: { gap: 4, marginTop: 4 },
});
