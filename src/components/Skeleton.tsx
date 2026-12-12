import { useEffect } from 'react';
import { StyleSheet, View, type StyleProp, type ViewStyle } from 'react-native';
import Animated, {
  cancelAnimation,
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withRepeat,
  withTiming,
  type SharedValue,
} from 'react-native-reanimated';

import { shimmer as shimmerTiming } from './motion';
import { colors, radius } from './theme';

// One clock per group of placeholders so their highlights move together.
// With reduce motion the blocks stay still.
export function useShimmer(): SharedValue<number> {
  const reduce = useReducedMotion();
  const clock = useSharedValue(0);
  useEffect(() => {
    if (reduce) return;
    clock.value = withRepeat(withTiming(1, shimmerTiming), -1, false);
    return () => cancelAnimation(clock);
  }, [reduce, clock]);
  return clock;
}

type Props = { shimmer: SharedValue<number>; style?: StyleProp<ViewStyle>; onBrand?: boolean };

// A placeholder block; size it with `style` to match the content it stands for.
export function Skeleton({ shimmer, style, onBrand }: Props) {
  // The band is 60% of the block wide and sweeps past either edge, whichever
  // side `start` resolves to.
  const band = useAnimatedStyle(() => ({ transform: [{ translateX: `${-170 + shimmer.value * 340}%` }] }));
  return (
    <View style={[styles.block, onBrand && styles.onBrand, style]}>
      <Animated.View style={[styles.band, onBrand && styles.bandOnBrand, band]} />
    </View>
  );
}

const styles = StyleSheet.create({
  block: { backgroundColor: colors.skeleton, borderRadius: radius.sm, overflow: 'hidden' },
  onBrand: { backgroundColor: colors.onBrandFill },
  band: {
    position: 'absolute',
    top: 0,
    bottom: 0,
    start: 0,
    width: '60%',
    backgroundImage: `linear-gradient(90deg, transparent, ${colors.shimmer}, transparent)`,
  },
  bandOnBrand: {
    backgroundImage: `linear-gradient(90deg, transparent, ${colors.onBrandFill}, transparent)`,
  },
});
