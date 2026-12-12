import { router } from 'expo-router';
import type { ReactNode } from 'react';
import { ScrollView, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Glass } from './Glass';
import { NavMenu } from './NavMenu';
import { PressableScale } from './PressableScale';
import { Skeleton, useShimmer } from './Skeleton';
import { colors, fonts, heroGradient, radius, shadow, space, type, ui } from './theme';

export type Back = { label: string; onPress: () => void };

export const backToBrowse: Back = { label: 'חזרה לחיפוש מורים', onPress: () => router.dismissTo('/') };

// Back to the previous screen, or to `fallback` when the screen was opened directly.
export const backTo = (fallback: '/' | '/dashboard'): Back => ({
  label: 'חזרה',
  onPress: () => (router.canGoBack() ? router.back() : router.replace(fallback)),
});

type Props = {
  // Unknown until the query params are read (they differ from the static HTML).
  title?: string;
  subtitle?: string;
  // Extra hero content under the title, e.g. the next lesson.
  summary?: ReactNode;
  back?: Back | null;
  // Sticky glass bar at the bottom (the screen's main action).
  footer?: ReactNode;
  children?: ReactNode;
};

function TitleSkeleton() {
  const shimmer = useShimmer();
  return <Skeleton shimmer={shimmer} onBrand style={styles.titleSkeleton} />;
}

// Every screen without its own hero: a compact gradient hero with back, the
// menu, the title and a short subtitle, then the content on a white sheet.
export function ScreenShell({ title, subtitle, summary, back = backToBrowse, footer, children }: Props) {
  const { top, bottom } = useSafeAreaInsets();
  return (
    <View style={styles.page}>
      <ScrollView
        style={styles.page}
        showsVerticalScrollIndicator={false}
        keyboardShouldPersistTaps="handled"
        contentContainerStyle={footer ? { paddingBottom: bottom + FOOTER_SPACE } : undefined}>
        <View style={[styles.hero, { paddingTop: top }]}>
          <View style={styles.heroColumn}>
            <View style={styles.barRow}>
              {back ? (
                <PressableScale
                  accessibilityRole="button"
                  accessibilityLabel={back.label}
                  onPress={back.onPress}
                  style={styles.back}>
                  <Text style={styles.backGlyph}>›</Text>
                </PressableScale>
              ) : (
                <View />
              )}
              <NavMenu />
            </View>
            {title === undefined ? (
              <TitleSkeleton />
            ) : (
              <Text role="heading" style={styles.headline}>
                {title}
              </Text>
            )}
            {subtitle ? <Text style={styles.subtitle}>{subtitle}</Text> : null}
            {summary}
          </View>
        </View>
        <View style={styles.body}>{children}</View>
      </ScrollView>
      {footer ? (
        <View style={[styles.footer, { paddingBottom: bottom + space.md }]}>
          <Glass tone="light" style={StyleSheet.absoluteFill} />
          <View style={styles.footerInner}>{footer}</View>
        </View>
      ) : null}
    </View>
  );
}

const FOOTER_SPACE = 48 + space.md * 2 + space.xl;

const styles = StyleSheet.create({
  page: { flex: 1, backgroundColor: colors.background },
  hero: {
    backgroundColor: colors.brandDeep,
    backgroundImage: heroGradient,
    paddingBottom: radius.sheet + space.lg,
  },
  heroColumn: { ...ui.screen, paddingTop: 0, paddingBottom: 0, gap: space.md },
  barRow: {
    height: 60,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  back: {
    width: 44,
    height: 44,
    borderRadius: radius.pill,
    backgroundColor: colors.onBrandFill,
    borderWidth: 1,
    borderColor: colors.onBrandBorder,
    alignItems: 'center',
    justifyContent: 'center',
  },
  backGlyph: {
    fontFamily: fonts.family,
    fontSize: 22,
    lineHeight: 26,
    color: colors.onPrimary,
    fontWeight: fonts.bold,
  },
  headline: {
    ...type.display,
    color: colors.onPrimary,
    paddingHorizontal: space.xs,
  },
  titleSkeleton: { width: 200, height: 34, marginVertical: 3, borderRadius: radius.md },
  subtitle: {
    ...type.body,
    color: colors.onBrandMuted,
    paddingHorizontal: space.xs,
    marginTop: -space.sm,
  },
  body: {
    ...ui.screen,
    marginTop: -radius.sheet,
    paddingTop: space.xl,
    paddingBottom: space.xxl,
    gap: space.lg,
    borderTopLeftRadius: radius.sheet,
    borderTopRightRadius: radius.sheet,
    backgroundColor: colors.background,
  },
  footer: {
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: 0,
    paddingHorizontal: space.lg,
    paddingTop: space.md,
    boxShadow: shadow.float,
  },
  footerInner: { width: '100%', maxWidth: 640 - space.lg * 2, alignSelf: 'center' },
});
