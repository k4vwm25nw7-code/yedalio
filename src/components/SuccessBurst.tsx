import { useEffect } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import Animated, {
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withSpring,
  withTiming,
  type SharedValue,
} from 'react-native-reanimated';

import { crossfade, enter, expand } from './motion';
import { haptic } from './PressableScale';
import { colors, fonts, radius, shadow } from './theme';

const SIZE = 88;
const SPARKS = 8;
const SPREAD = 64;

function Spark({ index, progress, reduce }: { index: number; progress: SharedValue<number>; reduce: boolean }) {
  const angle = (index / SPARKS) * Math.PI * 2;
  const style = useAnimatedStyle(() => {
    const distance = reduce ? 0 : SPREAD * progress.value;
    return {
      opacity: reduce ? 0 : progress.value < 0.6 ? progress.value / 0.6 : (1 - progress.value) / 0.4,
      transform: [
        { translateX: Math.cos(angle) * distance },
        { translateY: Math.sin(angle) * distance },
        { rotate: '45deg' },
      ],
    };
  });
  return <Animated.View style={[styles.spark, index % 2 ? styles.sparkAccent : null, style]} />;
}

// The booking success moment: a check that springs in and, when `celebrate`
// is set (the lesson is confirmed), a burst of sparkles and a success haptic.
// With reduce motion the check fades in and the sparkles stay hidden.
export function SuccessBurst({ celebrate }: { celebrate: boolean }) {
  const reduce = useReducedMotion();
  const pop = useSharedValue(0);
  const burst = useSharedValue(0);
  useEffect(() => {
    if (celebrate) haptic('success');
  }, [celebrate]);
  useEffect(() => {
    pop.value = reduce ? withTiming(1, crossfade) : withSpring(1, expand);
    if (celebrate && !reduce) burst.value = withTiming(1, { ...enter, duration: 700 });
  }, [celebrate, reduce, pop, burst]);
  const check = useAnimatedStyle(() => ({
    opacity: Math.min(1, pop.value * 1.5),
    transform: [{ scale: reduce ? 1 : 0.6 + 0.4 * pop.value }],
  }));
  return (
    <View style={styles.stage} aria-hidden>
      {Array.from({ length: SPARKS }, (_, i) => (
        <Spark key={i} index={i} progress={burst} reduce={reduce} />
      ))}
      <Animated.View style={[styles.check, !celebrate && styles.checkSent, check]}>
        <Text style={styles.checkGlyph}>✓</Text>
      </Animated.View>
    </View>
  );
}

const styles = StyleSheet.create({
  stage: { width: SIZE * 2, height: SIZE * 1.8, alignItems: 'center', justifyContent: 'center', alignSelf: 'center' },
  check: {
    width: SIZE,
    height: SIZE,
    borderRadius: radius.pill,
    backgroundColor: colors.success,
    alignItems: 'center',
    justifyContent: 'center',
    boxShadow: shadow.lifted,
  },
  checkSent: { backgroundColor: colors.primary },
  checkGlyph: { fontFamily: fonts.family, fontSize: 44, lineHeight: 52, fontWeight: fonts.bold, color: colors.onPrimary },
  spark: { position: 'absolute', width: 10, height: 10, borderRadius: 2, backgroundColor: colors.primary },
  sparkAccent: { backgroundColor: colors.accent },
});
