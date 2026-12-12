import { Link } from 'expo-router';
import { StyleSheet, Text, View } from 'react-native';

import { colors, fonts, radius, type, ui } from './theme';

export function SignInPrompt({ message }: { message: string }) {
  return (
    <View style={ui.screen}>
      <Text style={ui.text}>{message}</Text>
      <Link href="/login" style={styles.button}>
        להתחברות
      </Link>
    </View>
  );
}

// A link styled like a primary Button.
const styles = StyleSheet.create({
  button: {
    ...type.body,
    fontWeight: fonts.bold,
    color: colors.onPrimary,
    backgroundColor: colors.primary,
    borderRadius: radius.md,
    paddingHorizontal: 18,
    paddingVertical: 10,
    alignSelf: 'flex-start',
    overflow: 'hidden',
  },
});
