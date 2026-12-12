import { Image } from 'expo-image';
import { useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';

import { colors, type } from './theme';

// The tutor's photo, or the first letter of the name when there is none or
// it fails to load.
export function Avatar({ name, uri, size }: { name: string; uri: string | null; size: number }) {
  const [failed, setFailed] = useState<string | null>(null);
  const box = { width: size, height: size, borderRadius: size / 2 };
  if (uri && failed !== uri) {
    return <Image source={{ uri }} alt={name} contentFit="cover" style={box} onError={() => setFailed(uri)} />;
  }
  return (
    <View style={[box, styles.placeholder]}>
      <Text style={[styles.initial, { fontSize: size * 0.4, lineHeight: size * 0.5 }]}>{name.charAt(0)}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  placeholder: { backgroundColor: colors.primaryTint, alignItems: 'center', justifyContent: 'center' },
  initial: { ...type.title, color: colors.primary },
});
