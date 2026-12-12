import { Image } from 'expo-image';
import { StyleSheet, Text, View } from 'react-native';

import type { Tutor } from '@/lib/domain';

import { avatarGradient, avatarGradients, colors, fonts, shadow } from './theme';

// The same tutor always gets the same gradient.
function paletteIndex(id: string): number {
  let hash = 0;
  for (let i = 0; i < id.length; i++) hash = (hash * 31 + id.charCodeAt(i)) >>> 0;
  return hash % avatarGradients.length;
}

// Up to two initials: "דנה כהן" -> "דכ".
function initials(name: string): string {
  return name
    .trim()
    .split(/\s+/)
    .slice(0, 2)
    .map((word) => word.charAt(0))
    .join('');
}

type Props = { tutor: Pick<Tutor, 'id' | 'display_name' | 'photo_url'>; size: number };

// Photo, or a gradient monogram from the brand palette.
export function Avatar({ tutor, size }: Props) {
  const frame = { width: size, height: size, borderRadius: size / 2 };
  if (tutor.photo_url) {
    return (
      <View style={[styles.frame, frame]}>
        <Image source={{ uri: tutor.photo_url }} style={StyleSheet.absoluteFill} contentFit="cover" transition={150} />
      </View>
    );
  }
  const stops = avatarGradients[paletteIndex(tutor.id)];
  return (
    <View
      style={[styles.frame, frame, { backgroundColor: stops[0], backgroundImage: avatarGradient(stops) }]}
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants">
      <Text style={[styles.initials, { fontSize: size * 0.36, lineHeight: size * 0.44 }]}>
        {initials(tutor.display_name)}
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  frame: {
    overflow: 'hidden',
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.primaryTint,
    boxShadow: shadow.innerLight,
  },
  initials: { fontFamily: fonts.family, fontWeight: fonts.bold, color: colors.onPrimary, letterSpacing: 0.5 },
});
