import { BlurView } from 'expo-blur';
import type { ReactNode } from 'react';
import { Platform, StyleSheet, View, type StyleProp, type ViewStyle } from 'react-native';

import { colors } from './theme';

type Props = { tone?: 'light' | 'deep'; style?: StyleProp<ViewStyle>; children?: ReactNode };

// Translucent, blurred surface for floating chrome only (bars, CTA), never
// content. Android skips the blur (costly and inconsistent there) and uses a
// nearly opaque fill instead.
export function Glass({ tone = 'light', style, children }: Props) {
  const blur = Platform.OS !== 'android';
  const fill =
    tone === 'light' ? (blur ? colors.glass : colors.glassSolid) : blur ? colors.glassDeep : colors.glassDeepSolid;
  return (
    <View style={style}>
      {blur ? (
        <BlurView intensity={60} tint={tone === 'light' ? 'light' : 'dark'} style={StyleSheet.absoluteFill} />
      ) : null}
      <View style={[StyleSheet.absoluteFill, { backgroundColor: fill }]} />
      {children}
    </View>
  );
}
