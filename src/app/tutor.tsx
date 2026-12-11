import { Link, useLocalSearchParams } from 'expo-router';
import { useEffect, useState } from 'react';
import { ActivityIndicator, Image, ScrollView, StyleSheet, Text, View } from 'react-native';

import { modeLabel } from '@/components/TutorCard';
import { colors, ui } from '@/components/theme';
import { getTutor } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import type { Tutor } from '@/lib/domain';

function Section({ title, value }: { title: string; value: string }) {
  return (
    <View style={styles.section}>
      <Text style={ui.muted}>{title}</Text>
      <Text style={ui.text}>{value}</Text>
    </View>
  );
}

export default function TutorProfileScreen() {
  const { id } = useLocalSearchParams<{ id?: string }>();
  const { session } = useAuth();
  const userId = session?.user.id ?? null;
  // Keyed by user and tutor so a sign-out or account switch drops what the
  // previous viewer was allowed to see (e.g. their own pending profile).
  return <TutorProfile key={`${userId ?? ''}:${id ?? ''}`} id={id} signedIn={!!userId} />;
}

function TutorProfile({ id, signedIn }: { id?: string; signedIn: boolean }) {
  const [tutor, setTutor] = useState<Tutor | null | undefined>(undefined);

  // Static HTML is rendered without query params, so the first client render
  // must also be the loading state; a missing id resolves to "not found".
  useEffect(() => {
    let active = true;
    (id ? getTutor(id) : Promise.resolve(null)).then(
      (t) => active && setTutor(t),
      () => active && setTutor(null),
    );
    return () => {
      active = false;
    };
  }, [id]);

  if (tutor === null) {
    return (
      <View style={ui.screen}>
        <Text style={ui.text}>המורה לא נמצא/ה.</Text>
      </View>
    );
  }
  if (tutor === undefined) return <ActivityIndicator style={styles.loading} />;

  return (
    <ScrollView>
      <View style={ui.screen}>
        {tutor.photo_url ? <Image source={{ uri: tutor.photo_url }} style={styles.photo} /> : null}
        <Text style={ui.title}>{tutor.display_name}</Text>
        <Text style={styles.price}>₪{tutor.price_ils} לשעה</Text>
        {tutor.bio ? <Text style={ui.text}>{tutor.bio}</Text> : null}
        <Section title="מקצועות" value={tutor.subjects.join(', ')} />
        <Section title="שלבים" value={tutor.levels.join(', ')} />
        <Section title="אזורים" value={tutor.regions.join(', ')} />
        <Section title="אופן הלימוד" value={modeLabel(tutor)} />
        {tutor.status === 'approved' ? (
          <Link
            href={signedIn ? { pathname: '/book', params: { id: tutor.id } } : '/login'}
            style={styles.cta}>
            {signedIn ? 'שליחת בקשה לשיעור' : 'התחברו כדי לשלוח בקשה לשיעור'}
          </Link>
        ) : (
          <Text style={ui.muted}>הפרופיל ממתין לאישור מנהל ואינו מוצג לציבור.</Text>
        )}
        <Text style={ui.muted}>פרטי התשלום ויצירת הקשר יוצגו לאחר שהמורה יאשר/תאשר את הבקשה.</Text>
      </View>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  loading: { marginTop: 32 },
  photo: { width: 120, height: 120, borderRadius: 60, alignSelf: 'center' },
  price: { fontSize: 18, fontWeight: '600', color: colors.text },
  section: { gap: 2 },
  cta: {
    marginTop: 8,
    backgroundColor: colors.primary,
    color: '#fff',
    textAlign: 'center',
    fontSize: 16,
    fontWeight: '600',
    paddingVertical: 12,
    borderRadius: 10,
    overflow: 'hidden',
  },
});
