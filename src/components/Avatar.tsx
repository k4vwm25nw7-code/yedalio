import { Image } from 'expo-image';
import { useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';

import { avatarGradient, avatarGradients, colors, fonts, shadow } from './theme';

// The same seed always gets the same gradient.
function paletteIndex(seed: string): number {
  let hash = 0;
  for (let i = 0; i < seed.length; i++) hash = (hash * 31 + seed.charCodeAt(i)) >>> 0;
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

type Props = {
  name: string;
  uri: string | null;
  size: number;
  // Picks the monogram gradient (a tutor id); defaults to the name.
  seed?: string;
};

// The photo, or a gradient monogram from the brand palette when there is no
// photo or it fails to load.
export function Avatar({ name, uri, size, seed = name }: Props) {
  const [failed, setFailed] = useState<string | null>(null);
  const frame = { width: size, height: size, borderRadius: size / 2 };
  if (uri && failed !== uri) {
    return (
      <View style={[styles.frame, frame]}>
        <Image
          source={{ uri }}
          alt={name}
          style={StyleSheet.absoluteFill}
          contentFit="cover"
          transition={150}
          onError={() => setFailed(uri)}
        />
      </View>
    );
  }
  const stops = avatarGradients[paletteIndex(seed)];
  return (
    <View
      style={[styles.frame, frame, { backgroundColor: stops[0], backgroundImage: avatarGradient(stops) }]}
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants">
      <Text style={[styles.initials, { fontSize: size * 0.36, lineHeight: size * 0.44 }]}>{initials(name)}</Text>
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
