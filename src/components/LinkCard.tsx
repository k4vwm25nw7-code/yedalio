import { StyleSheet, Text, View } from 'react-native';

import { PressableScale } from './PressableScale';
import { colors, fonts, radius, shadow, space, type } from './theme';

// A tappable row that opens a related screen: title, one line, chevron.
export function LinkCard({ title, hint, onPress }: { title: string; hint: string; onPress: () => void }) {
  return (
    <PressableScale accessibilityRole="link" onPress={onPress} style={styles.card}>
      <View style={styles.text}>
        <Text style={styles.title}>{title}</Text>
        <Text style={styles.hint}>{hint}</Text>
      </View>
      <Text style={styles.chevron}>‹</Text>
    </PressableScale>
  );
}

const styles = StyleSheet.create({
  card: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.md,
    minHeight: 64,
    paddingHorizontal: space.lg,
    paddingVertical: space.md,
    borderRadius: radius.xl,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.background,
    boxShadow: shadow.lifted,
  },
  text: { flex: 1, gap: 2, alignItems: 'flex-start' },
  title: { ...type.label, fontWeight: fonts.bold, color: colors.text },
  hint: { ...type.small, color: colors.muted },
  chevron: { ...type.heading, color: colors.muted },
});
