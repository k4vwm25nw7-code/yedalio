import { Link } from 'expo-router';
import { Image, Pressable, StyleSheet, Text, View } from 'react-native';

import type { Tutor } from '@/lib/domain';

import { colors, fonts, shadow, type, ui } from './theme';

export function modeLabel(t: Pick<Tutor, 'online' | 'in_person'>): string {
  if (t.online && t.in_person) return 'אונליין ופרונטלי';
  return t.online ? 'אונליין' : 'פרונטלי';
}

export function TutorCard({ tutor }: { tutor: Tutor }) {
  return (
    <Link href={{ pathname: '/tutor', params: { id: tutor.id } }} asChild>
      <Pressable style={cardStyle}>
        {tutor.photo_url ? (
          <Image source={{ uri: tutor.photo_url }} style={styles.photo} />
        ) : (
          <View style={[styles.photo, styles.placeholder]}>
            <Text style={styles.initial}>{tutor.display_name.charAt(0)}</Text>
          </View>
        )}
        <View style={styles.body}>
          <Text style={ui.heading}>{tutor.display_name}</Text>
          <Text style={ui.muted} numberOfLines={1}>
            {tutor.subjects.join(' · ')}
          </Text>
          <Text style={ui.muted} numberOfLines={1}>
            {tutor.regions.join(', ')} · {modeLabel(tutor)}
          </Text>
          {tutor.price_ils !== null ? <Text style={styles.price}>החל מ-₪{tutor.price_ils} לשיעור</Text> : null}
        </View>
      </Pressable>
    </Link>
  );
}

const styles = StyleSheet.create({
  card: { flexDirection: 'row', gap: 12, alignItems: 'center' },
  photo: { width: 56, height: 56, borderRadius: 28 },
  placeholder: { backgroundColor: colors.primaryTint, alignItems: 'center', justifyContent: 'center' },
  initial: { ...type.title, fontSize: 22, lineHeight: 28, color: colors.primary },
  body: { flex: 1, gap: 2 },
  price: { ...type.body, fontSize: 15, fontWeight: fonts.bold, color: colors.primary },
});

// Link asChild merges styles by object spread, so the child needs a flat style.
const cardStyle = StyleSheet.flatten([ui.card, styles.card, { boxShadow: shadow.raised }]);
