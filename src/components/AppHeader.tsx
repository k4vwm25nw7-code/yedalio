import { Link, type Href } from 'expo-router';
import { Image, Pressable, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { useAuth } from '@/lib/auth';

import { colors, fonts, gradient, space, type } from './theme';

const logo = require('@/assets/images/logo.png');

function NavLink({ href, label }: { href: Href; label: string }) {
  return (
    <Link href={href} style={styles.link}>
      {label}
    </Link>
  );
}

export type NavItem = { href: Href; label: string };

// The app's destinations for the current viewer; sign-out is separate.
export function useNavItems(): NavItem[] {
  const { session, role } = useAuth();
  if (!session) return [{ href: '/', label: 'מורים' }, { href: '/login', label: 'התחברות' }];
  return [
    { href: '/', label: 'מורים' },
    { href: '/my-bookings', label: 'השיעורים שלי' },
    ...(role === 'tutor'
      ? [
          { href: '/dashboard', label: 'לוח מורה' },
          { href: '/availability', label: 'זמינות' },
        ]
      : []),
    ...(role === 'admin' ? [{ href: '/admin', label: 'ניהול' }] : []),
    { href: '/become-tutor', label: role === 'tutor' ? 'הפרופיל שלי' : 'הצטרפות כמורה' },
  ] satisfies NavItem[];
}

export function AppHeader() {
  const { session, signOut } = useAuth();
  const items = useNavItems();
  const { top } = useSafeAreaInsets();
  return (
    <View style={[styles.header, { paddingTop: top + space.md }]}>
      <Link href="/" asChild>
        <Pressable accessibilityLabel="מפגש" style={brandStyle}>
          <Image source={logo} style={styles.logo} />
          <Text style={styles.wordmark}>מפגש</Text>
        </Pressable>
      </Link>
      <View style={styles.nav}>
        {items.map((item) => (
          <NavLink key={item.label} href={item.href} label={item.label} />
        ))}
        {session ? (
          <Pressable accessibilityRole="button" onPress={signOut}>
            <Text style={styles.link}>התנתקות</Text>
          </Pressable>
        ) : null}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  header: {
    paddingHorizontal: space.lg,
    paddingBottom: space.md,
    gap: space.sm,
    backgroundColor: colors.brandDeep,
    backgroundImage: gradient,
  },
  brand: { flexDirection: 'row', alignItems: 'center', gap: space.sm, alignSelf: 'flex-start' },
  logo: { width: 32, height: 32 },
  wordmark: { ...type.title, fontSize: 24, lineHeight: 32, color: colors.onPrimary },
  nav: { flexDirection: 'row', flexWrap: 'wrap', columnGap: space.lg, rowGap: space.xs },
  link: { ...type.body, fontSize: 15, fontWeight: fonts.medium, color: colors.onPrimary, paddingVertical: space.xs },
});

// Link asChild merges styles by object spread, so the child needs a flat style.
const brandStyle = StyleSheet.flatten(styles.brand);
