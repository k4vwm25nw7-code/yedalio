import { router, type Href } from 'expo-router';
import { useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { useAuth } from '@/lib/auth';

import { BottomSheet } from './BottomSheet';
import { PressableScale } from './PressableScale';
import { colors, fonts, radius, space, type } from './theme';

type NavItem = { href: Href; label: string };

// The app's destinations for the current viewer; sign-out is separate.
function useNavItems(): NavItem[] {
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

// Round menu button in every screen's hero; opens the app's destinations in a sheet.
export function NavMenu() {
  const [open, setOpen] = useState(false);
  const items = useNavItems();
  const { session, signOut } = useAuth();
  const go = (action: () => void) => {
    setOpen(false);
    action();
  };
  return (
    <>
      <PressableScale
        accessibilityRole="button"
        accessibilityLabel="תפריט"
        onPress={() => setOpen(true)}
        style={styles.button}>
        <View style={styles.bar} />
        <View style={[styles.bar, styles.barShort]} />
      </PressableScale>
      <BottomSheet open={open} onClose={() => setOpen(false)} title="תפריט">
        <View style={styles.list}>
          {items.map((item) => (
            <Pressable
              key={item.label}
              accessibilityRole="link"
              onPress={() => go(() => router.push(item.href))}
              style={({ pressed }) => [styles.row, pressed && styles.rowPressed]}>
              <Text style={styles.label}>{item.label}</Text>
              <Text style={styles.chevron}>‹</Text>
            </Pressable>
          ))}
          {session ? (
            <Pressable
              accessibilityRole="button"
              onPress={() => go(signOut)}
              style={({ pressed }) => [styles.row, pressed && styles.rowPressed]}>
              <Text style={[styles.label, styles.signOut]}>התנתקות</Text>
            </Pressable>
          ) : null}
        </View>
      </BottomSheet>
    </>
  );
}

const styles = StyleSheet.create({
  button: {
    width: 44,
    height: 44,
    borderRadius: radius.pill,
    backgroundColor: colors.onBrandFill,
    borderWidth: 1,
    borderColor: colors.onBrandBorder,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 5,
  },
  bar: { width: 18, height: 2, borderRadius: 1, backgroundColor: colors.onPrimary },
  barShort: { width: 12, alignSelf: 'center' },
  list: { gap: space.xs },
  row: {
    minHeight: 52,
    paddingHorizontal: space.md,
    borderRadius: radius.md,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  rowPressed: { backgroundColor: colors.surface },
  label: { ...type.body, fontWeight: fonts.medium, color: colors.text },
  signOut: { color: colors.danger },
  chevron: { ...type.heading, color: colors.muted },
});
