import { useEffect, useRef, useState, type ComponentRef, type ReactNode } from 'react';
import { Modal, Pressable, ScrollView, StyleSheet, Text, useWindowDimensions, View } from 'react-native';
import { GestureDetector, GestureHandlerRootView, usePanGesture } from 'react-native-gesture-handler';
import Animated, {
  Extrapolation,
  interpolate,
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withSpring,
  withTiming,
} from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { scheduleOnRN } from 'react-native-worklets';

import { crossfade, sheet, SHEET_DISMISS_RATIO, SHEET_DISMISS_VELOCITY } from './motion';
import { colors, fonts, radius, shadow, space, type } from './theme';

type Props = {
  open: boolean;
  onClose: () => void;
  title: string;
  children: ReactNode;
  // Pinned under the scrolling content, e.g. the primary action.
  footer?: ReactNode;
};

// A modal sheet that rises from the bottom. Closes by dragging the top bar
// down, tapping the backdrop, the close button, Escape (web) or back (Android).
export function BottomSheet({ open, ...rest }: Props) {
  // Stays mounted after `open` turns false until the exit animation ends.
  const [mounted, setMounted] = useState(open);
  if (open && !mounted) setMounted(true);
  return mounted ? <Sheet open={open} onClosed={() => setMounted(false)} {...rest} /> : null;
}

function Sheet({ open, onClose, onClosed, title, children, footer }: Props & { onClosed: () => void }) {
  const reduce = useReducedMotion();
  const { height: windowHeight } = useWindowDimensions();
  const { bottom } = useSafeAreaInsets();
  const height = useSharedValue(windowHeight);
  // Distance the sheet is pushed down; 0 is fully open.
  const offset = useSharedValue(windowHeight);
  const dragStart = useSharedValue(0);
  // Opacity of the whole sheet; only animates with reduce motion (crossfade).
  const fade = useSharedValue(reduce ? 0 : 1);
  const closeRef = useRef<ComponentRef<typeof View>>(null);

  useEffect(() => {
    if (open) {
      if (reduce) {
        offset.value = 0;
        fade.value = withTiming(1, crossfade);
      } else {
        offset.value = withSpring(0, sheet);
      }
      // Move keyboard/screen-reader focus into the sheet.
      closeRef.current?.focus();
      return;
    }
    const done = (finished?: boolean) => {
      'worklet';
      if (finished) scheduleOnRN(onClosed);
    };
    if (reduce) fade.value = withTiming(0, crossfade, done);
    else offset.value = withSpring(height.value, { ...sheet, overshootClamping: true }, done);
  }, [open, reduce, offset, fade, height, onClosed]);

  const pan = usePanGesture({
    onBegin: () => {
      'worklet';
      dragStart.value = offset.value;
    },
    onUpdate: (e) => {
      'worklet';
      const next = dragStart.value + e.translationY;
      // Resist dragging above the open position.
      offset.value = next < 0 ? next / 5 : next;
    },
    onDeactivate: (e) => {
      'worklet';
      if (offset.value > height.value * SHEET_DISMISS_RATIO || e.velocityY > SHEET_DISMISS_VELOCITY) {
        scheduleOnRN(onClose);
      } else {
        offset.value = withSpring(0, sheet);
      }
    },
  });

  const sheetStyle = useAnimatedStyle(() => ({
    opacity: fade.value,
    transform: [{ translateY: offset.value }],
  }));
  const backdropStyle = useAnimatedStyle(() => ({
    opacity: fade.value * interpolate(offset.value, [0, height.value], [1, 0], Extrapolation.CLAMP),
  }));

  return (
    <Modal visible transparent animationType="none" onRequestClose={onClose}>
      <GestureHandlerRootView style={styles.root}>
        <Animated.View style={[styles.backdrop, backdropStyle]}>
          <Pressable style={StyleSheet.absoluteFill} onPress={onClose} accessible={false} />
        </Animated.View>
        <Animated.View
          role="dialog"
          aria-modal
          aria-label={title}
          accessibilityViewIsModal
          onLayout={(e) => {
            height.value = e.nativeEvent.layout.height;
          }}
          style={[styles.sheet, { maxHeight: windowHeight * 0.9, paddingBottom: bottom }, sheetStyle]}>
          <GestureDetector gesture={pan}>
            <View style={styles.grab}>
              <View style={styles.handle} />
              <View style={styles.header}>
                <Text role="heading" style={styles.title}>
                  {title}
                </Text>
                <Pressable
                  ref={closeRef}
                  accessibilityRole="button"
                  accessibilityLabel="סגירה"
                  onPress={onClose}
                  style={({ pressed }) => [styles.close, pressed && styles.closePressed]}>
                  <Text style={styles.closeGlyph}>✕</Text>
                </Pressable>
              </View>
            </View>
          </GestureDetector>
          <ScrollView style={styles.scroll} contentContainerStyle={styles.content} bounces={false}>
            {children}
          </ScrollView>
          {footer ? <View style={styles.footer}>{footer}</View> : null}
        </Animated.View>
      </GestureHandlerRootView>
    </Modal>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, justifyContent: 'flex-end', alignItems: 'center' },
  backdrop: { ...StyleSheet.absoluteFill, backgroundColor: colors.scrim },
  sheet: {
    width: '100%',
    maxWidth: 640,
    backgroundColor: colors.background,
    borderTopLeftRadius: radius.sheet,
    borderTopRightRadius: radius.sheet,
    boxShadow: shadow.sheet,
  },
  grab: { paddingTop: space.sm, paddingHorizontal: space.lg, userSelect: 'none' },
  handle: { alignSelf: 'center', width: 40, height: 5, borderRadius: radius.pill, backgroundColor: colors.border },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingTop: space.sm,
    paddingBottom: space.md,
  },
  title: { ...type.heading, fontSize: 20, lineHeight: 28, color: colors.text },
  close: {
    width: 44,
    height: 44,
    borderRadius: radius.pill,
    backgroundColor: colors.surface,
    alignItems: 'center',
    justifyContent: 'center',
  },
  closePressed: { backgroundColor: colors.border },
  closeGlyph: { fontFamily: fonts.family, fontSize: 16, lineHeight: 20, color: colors.text },
  scroll: { flexShrink: 1 },
  content: { paddingHorizontal: space.lg, paddingBottom: space.lg, gap: space.lg },
  footer: {
    paddingHorizontal: space.lg,
    paddingTop: space.md,
    paddingBottom: space.md,
    borderTopWidth: 1,
    borderTopColor: colors.border,
  },
});
