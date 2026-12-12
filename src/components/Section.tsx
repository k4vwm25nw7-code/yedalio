import type { ReactNode } from 'react';
import { StyleSheet, Text, View } from 'react-native';

import { colors, fonts, radius, shadow, space, type } from './theme';

type Props = { title?: string; hint?: string; children: ReactNode };

// A group of related fields or facts: a white card with a heading and an
// optional one-line explanation.
export function Section({ title, hint, children }: Props) {
  return (
    <View style={styles.card}>
      {title || hint ? (
        <View style={styles.head}>
          {title ? (
            <Text role="heading" aria-level={2} style={styles.title}>
              {title}
            </Text>
          ) : null}
          {hint ? <Text style={styles.hint}>{hint}</Text> : null}
        </View>
      ) : null}
      {children}
    </View>
  );
}

// A small caption above a group of chips inside a Section.
export function GroupLabel({ children }: { children: string }) {
  return <Text style={styles.label}>{children}</Text>;
}

type Tone = 'success' | 'warning' | 'danger' | 'info';

const TONE: Record<Tone, { fill: string; text: string }> = {
  success: { fill: colors.successTint, text: colors.success },
  warning: { fill: colors.warningTint, text: colors.warning },
  danger: { fill: colors.dangerTint, text: colors.danger },
  info: { fill: colors.infoTint, text: colors.info },
};

// A one-line status or outcome: profile status, "נשמר.", a failed action.
export function Banner({ tone, message }: { tone: Tone; message: string }) {
  const { fill, text } = TONE[tone];
  return (
    <View role={tone === 'danger' ? 'alert' : 'status'} style={[styles.banner, { backgroundColor: fill }]}>
      <View style={[styles.dot, { backgroundColor: text }]} />
      <Text style={[styles.bannerText, { color: text }]}>{message}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  card: {
    gap: space.md,
    padding: space.lg,
    borderRadius: radius.xl,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.background,
    boxShadow: shadow.lifted,
  },
  head: { gap: 2 },
  title: { ...type.heading, color: colors.text },
  hint: { ...type.small, color: colors.muted },
  label: { ...type.label, color: colors.text },
  banner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.sm,
    paddingHorizontal: space.lg,
    paddingVertical: space.md,
    borderRadius: radius.lg,
  },
  dot: { width: 8, height: 8, borderRadius: 4 },
  bannerText: { ...type.small, fontWeight: fonts.medium, flex: 1 },
});
