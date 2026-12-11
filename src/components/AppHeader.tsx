import { Link, type Href } from 'expo-router';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { useAuth } from '@/lib/auth';

import { colors } from './theme';

function NavLink({ href, label }: { href: Href; label: string }) {
  return (
    <Link href={href} style={styles.link}>
      {label}
    </Link>
  );
}

export function AppHeader() {
  const { session, role, signOut } = useAuth();
  const { top } = useSafeAreaInsets();
  return (
    <View style={[styles.header, { paddingTop: top + 8 }]}>
      <Link href="/" style={styles.brand}>
        ידעליו
      </Link>
      <View style={styles.nav}>
        <NavLink href="/" label="מורים" />
        {session ? (
          <>
            <NavLink href="/my-bookings" label="השיעורים שלי" />
            {role === 'tutor' ? (
              <>
                <NavLink href="/dashboard" label="לוח מורה" />
                <NavLink href="/availability" label="זמינות" />
              </>
            ) : null}
            {role === 'admin' ? <NavLink href="/admin" label="ניהול" /> : null}
            <NavLink href="/become-tutor" label={role === 'tutor' ? 'הפרופיל שלי' : 'הצטרפות כמורה'} />
            <Pressable accessibilityRole="button" onPress={signOut}>
              <Text style={styles.link}>התנתקות</Text>
            </Pressable>
          </>
        ) : (
          <NavLink href="/login" label="התחברות" />
        )}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  header: {
    paddingHorizontal: 16,
    paddingBottom: 8,
    gap: 6,
    backgroundColor: colors.background,
    borderBottomWidth: 1,
    borderBottomColor: colors.border,
  },
  brand: { fontSize: 22, fontWeight: '800', color: colors.primary },
  nav: { flexDirection: 'row', flexWrap: 'wrap', columnGap: 16, rowGap: 4 },
  link: { fontSize: 15, color: colors.primary, paddingVertical: 4 },
});
