import { useEffect } from 'react';
import type { ReactNode } from 'react';
import { StyleSheet, Text, View } from 'react-native';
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
import { Skeleton, useShimmer } from './Skeleton';
import { colors, fonts, radius, shadow, space, type } from './theme';

const logo = require('@/assets/images/logo.png');

// A form section card while it loads: heading plus two labelled fields.
function SectionSkeleton() {
  const shimmer = useShimmer();
  return (
    <View style={styles.sectionSkeleton}>
      <Skeleton shimmer={shimmer} style={styles.skeletonHeading} />
      {[0, 1].map((i) => (
        <View key={i} style={styles.skeletonField}>
          <Skeleton shimmer={shimmer} style={styles.skeletonLabel} />
          <Skeleton shimmer={shimmer} style={styles.skeletonInput} />
        </View>
      ))}
    </View>
  );
}

// Placeholders shaped like the content that is loading (section cards unless
// `children` gives a closer match), announced as a progress bar.
export function LoadingState({ label, sections = 2, children }: { label: string; sections?: number; children?: ReactNode }) {
  return (
    <View role="progressbar" aria-label={label} style={styles.loading}>
      {children ??
        Array.from({ length: sections }, (_, i) => <SectionSkeleton key={i} />)}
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

type EmptyProps = {
  title: string;
  hint?: string;
  action?: { title: string; onPress: () => void; primary?: boolean };
};

export function EmptyState({ title, hint, action }: EmptyProps) {
  return (
    <View style={styles.empty}>
      <FloatingMark />
      <Text style={styles.title}>{title}</Text>
      {hint ? <Text style={styles.hint}>{hint}</Text> : null}
      {action ? (
        <View style={styles.action}>
          <Button title={action.title} variant={action.primary ? 'primary' : 'secondary'} onPress={action.onPress} />
        </View>
      ) : null}
    </View>
  );
}

export function ErrorState({ message, onRetry }: { message: string; onRetry?: () => void }) {
  return (
    <View role="alert" style={styles.error}>
      <View style={styles.errorMark}>
        <Text style={styles.errorGlyph}>!</Text>
      </View>
      <View style={styles.errorBody}>
        <Text style={styles.errorText}>{message}</Text>
        {onRetry ? (
          <View style={styles.retry}>
            <Button title="נסו שוב" variant="destructive" onPress={onRetry} />
          </View>
        ) : null}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  loading: { gap: space.lg },
  sectionSkeleton: {
    gap: space.lg,
    padding: space.lg,
    borderRadius: radius.xl,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.background,
  },
  skeletonHeading: { width: 140, height: 18 },
  skeletonField: { gap: space.sm },
  skeletonLabel: { width: 80, height: 12 },
  skeletonInput: { height: 48, borderRadius: radius.md },
  empty: {
    alignItems: 'center',
    gap: space.sm,
    paddingVertical: space.xl,
    paddingHorizontal: space.lg,
    borderRadius: radius.xl,
    backgroundColor: colors.surface,
  },
  mark: { width: 44, height: 44, opacity: 0.4, marginBottom: space.xs },
  title: { ...type.body, fontWeight: fonts.medium, color: colors.text, textAlign: 'center' },
  hint: { ...type.small, color: colors.muted, textAlign: 'center' },
  action: { marginTop: space.sm },
  error: {
    flexDirection: 'row',
    gap: space.md,
    padding: space.lg,
    borderRadius: radius.xl,
    backgroundColor: colors.dangerTint,
    boxShadow: shadow.card,
  },
  errorMark: {
    width: 32,
    height: 32,
    borderRadius: radius.pill,
    backgroundColor: colors.danger,
    alignItems: 'center',
    justifyContent: 'center',
  },
  errorGlyph: { ...type.body, fontWeight: fonts.bold, color: colors.onPrimary },
  errorBody: { flex: 1, gap: space.md, alignItems: 'flex-start' },
  retry: { alignSelf: 'flex-start' },
  errorText: { ...type.body, color: colors.danger },
});
