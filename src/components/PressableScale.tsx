import * as Haptics from 'expo-haptics';
import { Platform, Pressable, type PressableProps, type StyleProp, type ViewStyle } from 'react-native';
import Animated, { useAnimatedStyle, useReducedMotion, useSharedValue, withSpring } from 'react-native-reanimated';

import { press, PRESS_SCALE } from './motion';

// Haptics are a bonus, never the only feedback: skipped on web (where the
// Vibration API would buzz phones unexpectedly) and failures are ignored.
export function haptic(kind: 'select' | 'success' = 'select') {
  if (Platform.OS === 'web') return;
  const done =
    kind === 'select'
      ? Haptics.selectionAsync()
      : Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
  done.catch(() => {});
}

const AnimatedPressable = Animated.createAnimatedComponent(Pressable);

type Props = Omit<PressableProps, 'style'> & { style?: StyleProp<ViewStyle>; haptics?: boolean };

// A Pressable that springs down while held. With reduce motion it dims instead.
export function PressableScale({ style, haptics = true, onPressIn, onPressOut, onPress, ...rest }: Props) {
  const pressed = useSharedValue(0);
  const reduce = useReducedMotion();
  const animated = useAnimatedStyle(() => ({
    opacity: reduce ? 1 - 0.15 * pressed.value : 1,
    transform: [{ scale: reduce ? 1 : 1 - (1 - PRESS_SCALE) * pressed.value }],
  }));
  return (
    <AnimatedPressable
      {...rest}
      style={[style, animated]}
      onPressIn={(e) => {
        pressed.value = withSpring(1, press);
        onPressIn?.(e);
      }}
      onPressOut={(e) => {
        pressed.value = withSpring(0, press);
        onPressOut?.(e);
      }}
      onPress={(e) => {
        if (haptics) haptic();
        onPress?.(e);
      }}
    />
  );
}
