import { useEffect } from 'react';
import { useAnimatedStyle, useReducedMotion, useSharedValue, withDelay, withTiming } from 'react-native-reanimated';

import { crossfade, enter, ENTER_MAX_STAGGERED, ENTER_RISE, ENTER_STAGGER } from './motion';

// Fade + rise on mount, staggered by position; items past the eighth share
// the last delay. With reduce motion it is a plain crossfade.
export function useEnter(index = 0) {
  const reduce = useReducedMotion();
  const progress = useSharedValue(0);
  useEffect(() => {
    const delay = Math.min(index, ENTER_MAX_STAGGERED) * ENTER_STAGGER;
    progress.value = withDelay(delay, withTiming(1, reduce ? crossfade : enter));
  }, [index, reduce, progress]);
  return useAnimatedStyle(() => ({
    opacity: progress.value,
    transform: [{ translateY: reduce ? 0 : (1 - progress.value) * ENTER_RISE }],
  }));
}
