import { useEffect } from 'react';
import { ActivityIndicator, StyleSheet, Text, View } from 'react-native';
import Animated, {
  cancelAnimation,
  Easing,
  ReduceMotion,
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withRepeat,
  withTiming,
} from 'react-native-reanimated';

import { Button } from './Button';
import { colors, radius, space, type } from './theme';

const logo = require('@/assets/images/logo.png');

export function LoadingState() {
  return (
    <View style={styles.loading}>
      <ActivityIndicator size="large" color={colors.primary} />
    </View>
  );
}

// The logo mark drifts gently up and down; still when reduce motion is on.
function FloatingMark() {
  const reduce = useReducedMotion();
  const lift = useSharedValue(0);
  useEffect(() => {
    if (reduce) return;
    lift.value = withRepeat(
      withTiming(1, { duration: 2400, easing: Easing.inOut(Easing.sin), reduceMotion: ReduceMotion.System }),
      -1,
      true,
    );
    return () => cancelAnimation(lift);
  }, [reduce, lift]);
  const style = useAnimatedStyle(() => ({ transform: [{ translateY: -6 * lift.value }] }));
  return <Animated.Image source={logo} style={[styles.mark, style]} />;
}

type EmptyProps = { title: string; hint?: string; action?: { title: string; onPress: () => void } };

export function EmptyState({ title, hint, action }: EmptyProps) {
  return (
    <View style={styles.empty}>
      <FloatingMark />
      <Text style={styles.title}>{title}</Text>
      {hint ? <Text style={styles.hint}>{hint}</Text> : null}
      {action ? <Button title={action.title} variant="secondary" onPress={action.onPress} /> : null}
    </View>
  );
}

export function ErrorState({ message, onRetry }: { message: string; onRetry?: () => void }) {
  return (
    <View style={styles.error}>
      <Text style={styles.errorText}>{message}</Text>
      {onRetry ? <Button title="נסו שוב" variant="secondary" onPress={onRetry} /> : null}
    </View>
  );
}

const styles = StyleSheet.create({
  loading: { paddingVertical: space.xl, alignItems: 'center' },
  empty: {
    alignItems: 'center',
    gap: space.sm,
    paddingVertical: space.lg,
    paddingHorizontal: space.lg,
    borderRadius: radius.lg,
    backgroundColor: colors.surface,
  },
  mark: { width: 40, height: 40, opacity: 0.35 },
  title: { ...type.body, color: colors.muted, textAlign: 'center' },
  hint: { ...type.small, color: colors.muted, textAlign: 'center' },
  error: {
    gap: space.md,
    padding: space.lg,
    borderRadius: radius.lg,
    backgroundColor: colors.dangerTint,
    alignItems: 'flex-start',
  },
  errorText: { ...type.body, color: colors.danger },
});
