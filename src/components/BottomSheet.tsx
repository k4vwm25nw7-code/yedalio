import { useCallback, useEffect, useMemo, useRef, useState, type ComponentRef, type ReactNode } from 'react';
import { Modal, Platform, Pressable, ScrollView, StyleSheet, Text, useWindowDimensions, View } from 'react-native';
import { GestureDetector, GestureHandlerRootView, usePanGesture } from 'react-native-gesture-handler';
import Animated, {
  Extrapolation,
  interpolate,
  runOnUI,
  useAnimatedReaction,
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withSpring,
  withTiming,
  type SharedValue,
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
  footer?: ReactNode;
};

function sheetAnimateOpen(reduce: boolean, offset: SharedValue<number>, fade: SharedValue<number>) {
  'worklet';
  if (reduce) {
    offset.value = 0;
    fade.value = withTiming(1, crossfade);
  } else {
    offset.value = withSpring(0, sheet);
  }
}

function sheetAnimateClose(
  reduce: boolean,
  offset: SharedValue<number>,
  dragOffset: SharedValue<number>,
  fade: SharedValue<number>,
  height: SharedValue<number>,
  onClosed: () => void,
) {
  'worklet';
  offset.value = offset.value + dragOffset.value;
  dragOffset.value = 0;
  const done = (finished?: boolean) => {
    'worklet';
    if (finished) scheduleOnRN(onClosed);
  };
  if (reduce) fade.value = withTiming(0, crossfade, done);
  else offset.value = withSpring(height.value, { ...sheet, overshootClamping: true }, done);
}

function sheetSetHeight(height: SharedValue<number>, h: number) {
  'worklet';
  height.value = h;
}

function makeSheetPanHandlers(
  dragOffset: SharedValue<number>,
  sheetOffset: SharedValue<number>,
  sheetHeight: SharedValue<number>,
  dragStart: SharedValue<number>,
  onClose: () => void,
) {
  return {
    onBegin: () => {
      'worklet';
      dragStart.value = dragOffset.value;
    },
    onUpdate: (e: { translationY: number }) => {
      'worklet';
      const next = dragStart.value + e.translationY;
      dragOffset.value = next < 0 ? next / 5 : next;
    },
    onDeactivate: (e: { velocityY: number }) => {
      'worklet';
      const travel = sheetOffset.value + dragOffset.value;
      if (travel > sheetHeight.value * SHEET_DISMISS_RATIO || e.velocityY > SHEET_DISMISS_VELOCITY) {
        scheduleOnRN(onClose);
      } else {
        dragOffset.value = withSpring(0, sheet);
      }
    },
  };
}

export function BottomSheet({ open, ...rest }: Props) {
  const [mounted, setMounted] = useState(open);
  if (open && !mounted) setMounted(true);
  return mounted ? <Sheet open={open} onClosed={() => setMounted(false)} {...rest} /> : null;
}

function Sheet({ open, onClose, onClosed, title, children, footer }: Props & { onClosed: () => void }) {
  const reduce = useReducedMotion();
  const { height: windowHeight } = useWindowDimensions();
  const { bottom } = useSafeAreaInsets();
  const sheetHeight = useSharedValue(windowHeight);
  const sheetOffset = useSharedValue(windowHeight);
  const dragOffset = useSharedValue(0);
  const dragStart = useSharedValue(0);
  const fade = useSharedValue(reduce ? 0 : 1);
  const closeRef = useRef<ComponentRef<typeof View>>(null);
  const onClosedRef = useRef(onClosed);
  const finishUnmount = useCallback(() => {
    onClosedRef.current();
  }, []);
  const isOpen = useSharedValue(open);
  const reduceMotion = useSharedValue(reduce);

  useEffect(() => {
    onClosedRef.current = onClosed;
    isOpen.value = open;
    reduceMotion.value = reduce;
    if (open) closeRef.current?.focus();
  }, [open, reduce, onClosed, isOpen, reduceMotion]);

  useEffect(() => {
    if (!open || Platform.OS !== 'web') return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose]);

  useAnimatedReaction(
    () => isOpen.value,
    (current, previous) => {
      if (current === previous) return;
      if (current) {
        sheetAnimateOpen(reduceMotion.value, sheetOffset, fade);
      } else {
        sheetAnimateClose(reduceMotion.value, sheetOffset, dragOffset, fade, sheetHeight, finishUnmount);
      }
    },
  );

  const panHandlers = useMemo(
    () => makeSheetPanHandlers(dragOffset, sheetOffset, sheetHeight, dragStart, onClose),
    [dragOffset, sheetOffset, sheetHeight, dragStart, onClose],
  );
  const pan = usePanGesture(panHandlers);

  const sheetStyle = useAnimatedStyle(() => ({
    opacity: fade.value,
    transform: [{ translateY: sheetOffset.value + dragOffset.value }],
  }));
  const backdropStyle = useAnimatedStyle(() => ({
    opacity:
      fade.value *
      interpolate(sheetOffset.value + dragOffset.value, [0, sheetHeight.value], [1, 0], Extrapolation.CLAMP),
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
            runOnUI(sheetSetHeight)(sheetHeight, e.nativeEvent.layout.height);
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
          <ScrollView
            style={styles.scroll}
            contentContainerStyle={styles.content}
            bounces={false}
            showsVerticalScrollIndicator={false}>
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
  scroll: { flexShrink: 1, ...(Platform.OS === 'web' ? { scrollbarWidth: 'none' as const } : null) },
  content: { paddingHorizontal: space.lg, paddingBottom: space.lg, gap: space.lg },
  footer: {
    paddingHorizontal: space.lg,
    paddingTop: space.md,
    paddingBottom: space.md,
    borderTopWidth: 1,
    borderTopColor: colors.border,
  },
});