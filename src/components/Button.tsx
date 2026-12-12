import { ActivityIndicator, Pressable, StyleSheet, Text } from 'react-native';

import { colors, fonts, radius, space, type } from './theme';

type Variant = 'primary' | 'secondary' | 'danger' | 'destructive' | 'ghost';

type Props = {
  title: string;
  onPress: () => void;
  variant?: Variant;
  disabled?: boolean;
  busy?: boolean;
};

// Label (and spinner) colour per variant.
const LABEL: Record<Variant, string> = {
  primary: colors.onPrimary,
  secondary: colors.primary,
  danger: colors.onPrimary,
  destructive: colors.danger,
  ghost: colors.primary,
};

export function Button({ title, onPress, variant = 'primary', disabled, busy }: Props) {
  const inactive = disabled || busy;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ disabled: !!inactive, busy: !!busy }}
      onPress={onPress}
      disabled={inactive}
      style={({ pressed }) => [
        styles.base,
        styles[variant],
        pressed && !inactive && styles.pressed,
        busy && styles.busy,
        disabled && styles.disabled,
      ]}>
      {busy ? (
        <ActivityIndicator color={LABEL[variant]} />
      ) : (
        <Text style={[styles.label, { color: LABEL[variant] }]}>{title}</Text>
      )}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  base: {
    minHeight: 44,
    paddingHorizontal: 18,
    borderRadius: radius.md,
    alignItems: 'center',
    justifyContent: 'center',
  },
  primary: { backgroundColor: colors.primary },
  secondary: { backgroundColor: colors.background, borderWidth: 1, borderColor: colors.primary },
  danger: { backgroundColor: colors.danger },
  // Outlined, for a destructive action next to calmer ones.
  destructive: { backgroundColor: 'transparent', borderWidth: 1, borderColor: colors.danger },
  ghost: { backgroundColor: 'transparent', paddingHorizontal: space.md },
  pressed: { opacity: 0.85, transform: [{ scale: 0.98 }] },
  busy: { opacity: 0.8 },
  disabled: { opacity: 0.45 },
  label: { ...type.body, fontWeight: fonts.bold },
});
