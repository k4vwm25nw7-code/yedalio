import { router } from 'expo-router';

import { EmptyState } from './States';

export function SignInPrompt({ message }: { message: string }) {
  return (
    <EmptyState
      title={message}
      hint="נשלח אליך קישור התחברות במייל, בלי סיסמה."
      action={{ title: 'להתחברות', onPress: () => router.push('/login'), primary: true }}
    />
  );
}
