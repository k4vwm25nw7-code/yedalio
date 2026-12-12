import { StyleSheet, Text, View } from 'react-native';

import { colors, fonts, radius, type } from './theme';

type Tone = 'brand' | 'neutral' | 'onBrand';

// A small non-interactive fact: a subject, a region, "אונליין".
export function Badge({ label, tone = 'neutral', clip = true }: { label: string; tone?: Tone; clip?: boolean }) {
  return (
    <View style={[styles.badge, styles[tone], !clip && styles.noClip]}>
      <Text style={[styles.label, labelTone[tone]]} numberOfLines={clip ? 1 : undefined}>
        {label}
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  badge: {
    minHeight: 26,
    paddingHorizontal: 10,
    borderRadius: radius.pill,
    justifyContent: 'center',
    flexShrink: 1,
  },
  noClip: { flexShrink: 0 },
  brand: { backgroundColor: colors.primaryTint },
  neutral: { backgroundColor: colors.surface, borderWidth: 1, borderColor: colors.border },
  onBrand: { backgroundColor: colors.onBrandFill, borderWidth: 1, borderColor: colors.onBrandBorder },
  label: { ...type.caption, fontSize: 13, lineHeight: 18, fontWeight: fonts.medium },
});

const labelTone = StyleSheet.create({
  brand: { color: colors.primary },
  neutral: { color: colors.muted },
  onBrand: { color: colors.onPrimary },
});
