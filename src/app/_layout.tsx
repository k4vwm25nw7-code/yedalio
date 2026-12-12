import { Heebo_400Regular } from '@expo-google-fonts/heebo/400Regular';
import { Heebo_500Medium } from '@expo-google-fonts/heebo/500Medium';
import { Heebo_700Bold } from '@expo-google-fonts/heebo/700Bold';
import { FontDisplay, useFonts } from 'expo-font';
import { Stack } from 'expo-router';

import { AppHeader } from '@/components/AppHeader';
import { colors } from '@/components/theme';
import { AuthProvider } from '@/lib/auth';

export default function RootLayout() {
  // Nothing waits for the font: text renders in the system font until Heebo
  // swaps in. The static render emits the @font-face rules into the HTML.
  useFonts([
    {
      fontFamily: 'Heebo',
      fontDefinitions: [
        { path: Heebo_400Regular, weight: 400, display: FontDisplay.SWAP },
        { path: Heebo_500Medium, weight: 500, display: FontDisplay.SWAP },
        { path: Heebo_700Bold, weight: 700, display: FontDisplay.SWAP },
      ],
    },
  ]);
  return (
    <AuthProvider>
      <Stack
        screenOptions={{
          header: () => <AppHeader />,
          contentStyle: { backgroundColor: colors.background },
          title: 'מפגש',
        }}>
        <Stack.Screen name="index" options={{ headerShown: false }} />
        <Stack.Screen name="tutor" options={{ headerShown: false }} />
        <Stack.Screen name="my-bookings" options={{ headerShown: false }} />
      </Stack>
    </AuthProvider>
  );
}
