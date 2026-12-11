import { Stack } from 'expo-router';

import { AppHeader } from '@/components/AppHeader';
import { colors } from '@/components/theme';
import { AuthProvider } from '@/lib/auth';

export default function RootLayout() {
  return (
    <AuthProvider>
      <Stack
        screenOptions={{
          header: () => <AppHeader />,
          contentStyle: { backgroundColor: colors.background },
          title: 'ידעליו',
        }}
      />
    </AuthProvider>
  );
}
