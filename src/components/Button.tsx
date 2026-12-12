import { ActivityIndicator, StyleSheet, Text } from 'react-native';

import { PressableScale } from './PressableScale';
import { colors, fonts, radius, shadow, space, type } from './theme';

type Variant = 'primary' | 'secondary' | 'destructive' | 'ghost';

type Props = {
  title: string;
  onPress: () => void;
  variant?: Variant;
  disabled?: boolean;
  busy?: boolean;
  // Stretch to the width of the container.
  block?: boolean;
};

// Label (and spinner) colour per variant.
const LABEL: Record<Variant, string> = {
  primary: colors.onPrimary,
  secondary: colors.primary,
  destructive: colors.danger,
  ghost: colors.primary,
};

export function Button({ title, onPress, variant = 'primary', disabled, busy, block }: Props) {
  const inactive = disabled || busy;
  return (
    <PressableScale
      accessibilityRole="button"
      accessibilityLabel={title}
      accessibilityState={{ disabled: !!inactive, busy: !!busy }}
      onPress={onPress}
      disabled={inactive}
      style={[styles.base, styles[variant], block && styles.block, disabled && styles.disabled]}>
      {busy ? (
        <ActivityIndicator color={LABEL[variant]} />
      ) : (
        <Text style={[styles.label, { color: LABEL[variant] }]} numberOfLines={1}>
          {title}
        </Text>
      )}
    </PressableScale>
  );
}

const styles = StyleSheet.create({
  base: {
    minHeight: 48,
    paddingHorizontal: space.xl - 4,
    borderRadius: radius.md,
    alignItems: 'center',
    justifyContent: 'center',
  },
  block: { alignSelf: 'stretch' },
  primary: { backgroundColor: colors.primary, boxShadow: shadow.raised },
  secondary: { backgroundColor: colors.primaryTint },
  // Outlined, for a destructive action next to calmer ones.
  destructive: { backgroundColor: colors.background, borderWidth: 1, borderColor: colors.danger },
  ghost: { backgroundColor: 'transparent', paddingHorizontal: space.md },
  disabled: { opacity: 0.45 },
  label: { ...type.body, fontWeight: fonts.bold },
});
