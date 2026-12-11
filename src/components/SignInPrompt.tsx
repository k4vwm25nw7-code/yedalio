import { Link } from 'expo-router';
import { Text, View } from 'react-native';

import { ui } from './theme';

export function SignInPrompt({ message }: { message: string }) {
  return (
    <View style={ui.screen}>
      <Text style={ui.text}>{message}</Text>
      <Link href="/login" style={ui.link}>
        להתחברות
      </Link>
    </View>
  );
}
