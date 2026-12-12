import { StyleSheet, Text, View } from 'react-native';

import type { Review } from '@/lib/api';
import { averageRating, TIME_ZONE } from '@/lib/domain';

import { EmptyState } from './States';
import { colors, fonts, type, ui } from './theme';

const stars = (rating: number) => '★'.repeat(rating) + '☆'.repeat(5 - rating);

// Reviewers stay anonymous: other users' profiles are private.
export function ReviewList({ reviews }: { reviews: Review[] }) {
  const average = averageRating(reviews.map((r) => r.rating));
  return (
    <View style={styles.wrap}>
      <Text style={ui.heading}>ביקורות</Text>
      {average === null ? (
        <EmptyState title="עדיין אין ביקורות." />
      ) : (
        <Text style={styles.average}>
          ★ {average} · {reviews.length} ביקורות
        </Text>
      )}
      {reviews.map((r) => (
        <View key={r.id} style={ui.card}>
          <Text style={styles.stars}>{stars(r.rating)}</Text>
          {r.body ? <Text style={ui.text}>{r.body}</Text> : null}
          <Text style={ui.muted}>
            תלמיד/ה · {new Date(r.created_at).toLocaleDateString('he-IL', { timeZone: TIME_ZONE })}
          </Text>
        </View>
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { gap: 8 },
  average: { ...type.body, fontWeight: fonts.bold, color: colors.text },
  stars: { ...type.body, color: colors.warning, letterSpacing: 2 },
});
