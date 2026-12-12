import { useEffect } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import Animated, { useAnimatedStyle, useSharedValue, withTiming } from 'react-native-reanimated';

import { haptic } from './PressableScale';
import { quick } from './motion';
import { colors, fonts, radius, shadow, space, type } from './theme';

type Option<T extends string> = { value: T; label: string };

type Props<T extends string> = {
  options: readonly Option<T>[];
  value: T;
  onChange: (value: T) => void;
  label: string;
  size?: 'regular' | 'compact';
};

function Segment<T extends string>({
  option,
  selected,
  onPress,
  compact,
}: {
  option: Option<T>;
  selected: boolean;
  onPress: () => void;
  compact: boolean;
}) {
  // The white thumb crossfades into the chosen segment (opacity only).
  const shown = useSharedValue(selected ? 1 : 0);
  useEffect(() => {
    shown.value = withTiming(selected ? 1 : 0, quick);
  }, [selected, shown]);
  const thumb = useAnimatedStyle(() => ({ opacity: shown.value }));
  return (
    <Pressable
      accessibilityRole="radio"
      accessibilityState={{ checked: selected }}
      onPress={() => {
        if (selected) return;
        haptic();
        onPress();
      }}
      style={[styles.segment, compact ? styles.segmentCompact : styles.segmentRegular]}>
      <Animated.View style={[styles.thumb, compact && styles.thumbCompact, thumb]} pointerEvents="none" />
      <Text style={[styles.label, selected && styles.labelSelected]} numberOfLines={1}>
        {option.label}
      </Text>
    </Pressable>
  );
}

// An iOS-style segmented control: a single choice from 2-4 short options.
export function Segmented<T extends string>({ options, value, onChange, label, size = 'regular' }: Props<T>) {
  const compact = size === 'compact';
  return (
    <View accessibilityRole="radiogroup" accessibilityLabel={label} style={[styles.track, compact && styles.trackCompact]}>
      {options.map((o) => (
        <Segment key={o.value} option={o} selected={o.value === value} onPress={() => onChange(o.value)} compact={compact} />
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  track: {
    flexDirection: 'row',
    padding: 3,
    borderRadius: radius.md,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
  },
  trackCompact: { borderRadius: radius.pill, alignSelf: 'flex-start' },
  segment: { alignItems: 'center', justifyContent: 'center' },
  segmentRegular: { flex: 1, minHeight: 40, paddingHorizontal: space.sm },
  segmentCompact: { minHeight: 38, paddingHorizontal: space.md },
  thumb: {
    ...StyleSheet.absoluteFill,
    borderRadius: radius.sm + 2,
    backgroundColor: colors.background,
    boxShadow: shadow.raised,
  },
  thumbCompact: { borderRadius: radius.pill },
  label: { ...type.label, fontWeight: fonts.regular, color: colors.muted },
  labelSelected: { fontWeight: fonts.bold, color: colors.text },
});
