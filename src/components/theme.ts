import type { TextStyle, ViewStyle } from 'react-native';

// Design tokens. Import-free at runtime so node can load it in unit tests.
export const colors = {
  brandDeep: '#1E1A6B',
  brandMid: '#3B1F8F',
  primary: '#6D28D9',
  primaryTint: '#EDE9FE',
  // Fills only (e.g. the logo dot), never text: too light on white.
  accent: '#F5A43A',
  text: '#1A1730',
  muted: '#5B5876',
  border: '#E4E2EE',
  surface: '#F7F6FB',
  background: '#FFFFFF',
  onPrimary: '#FFFFFF',
  success: '#15803D',
  successTint: '#DCFCE7',
  warning: '#B45309',
  warningTint: '#FEF3C7',
  danger: '#B91C1C',
  dangerTint: '#FEE2E2',
  info: '#1D4ED8',
  infoTint: '#DBEAFE',
  // Placeholder blocks while loading.
  skeleton: '#EEECF5',
  shimmer: 'rgba(255, 255, 255, 0.75)',
  // Floating chrome: light glass over content, deep glass over the brand hero.
  glass: 'rgba(255, 255, 255, 0.72)',
  glassSolid: 'rgba(255, 255, 255, 0.94)',
  glassDeep: 'rgba(30, 26, 107, 0.78)',
  glassDeepSolid: 'rgba(30, 26, 107, 0.96)',
  // Translucent white on the brand gradient (buttons, pills, secondary text).
  onBrandFill: 'rgba(255, 255, 255, 0.16)',
  onBrandBorder: 'rgba(255, 255, 255, 0.24)',
  onBrandMuted: 'rgba(255, 255, 255, 0.82)',
  scrim: 'rgba(17, 14, 48, 0.48)',
  glow: 'rgba(252, 211, 136, 0.32)',
  glowFade: 'rgba(252, 211, 136, 0)',
  violetGlow: 'rgba(139, 92, 246, 0.45)',
  violetGlowFade: 'rgba(139, 92, 246, 0)',
};

// Monogram avatar gradients (start, end), all within the brand family. White
// initials must stay readable on both stops (checked by the theme test).
export const avatarGradients: readonly (readonly [string, string])[] = [
  ['#1E1A6B', '#4F46E5'],
  ['#4C1D95', '#7C3AED'],
  ['#312E81', '#6D28D9'],
  ['#6B21A8', '#A21CAF'],
  ['#1E3A8A', '#4338CA'],
  ['#5B21B6', '#B45309'],
];

// CSS value for the web-only backgroundImage style; always set a backgroundColor fallback.
export const gradient = `linear-gradient(135deg, ${colors.brandDeep}, ${colors.primary})`;

// The hero stage: brand gradient with a soft amber glow away from the text
// (top-left, the end side in RTL) and a violet bloom at the bottom.
export const heroGradient = [
  `radial-gradient(ellipse 120% 80% at 92% -10%, ${colors.glow}, ${colors.glowFade} 58%)`,
  `radial-gradient(circle at 100% 100%, ${colors.violetGlow}, ${colors.violetGlowFade} 60%)`,
  `linear-gradient(160deg, ${colors.brandDeep} 10%, ${colors.brandMid} 60%, ${colors.primary})`,
].join(', ');

export const avatarGradient = ([from, to]: readonly [string, string]) => `linear-gradient(135deg, ${from}, ${to})`;

export const space = { xs: 4, sm: 8, md: 12, lg: 16, xl: 24, xxl: 32 };

export const radius = { sm: 8, md: 12, lg: 16, xl: 24, sheet: 28, pill: 999 };

// Heebo is loaded with weights 400/500/700 only (see _layout.tsx).
export const fonts = {
  family: 'Heebo, system-ui, sans-serif',
  regular: '400',
  medium: '500',
  bold: '700',
} as const;

export const type = {
  display: { fontFamily: fonts.family, fontSize: 34, lineHeight: 40, fontWeight: fonts.bold, letterSpacing: -0.5 },
  price: { fontFamily: fonts.family, fontSize: 22, lineHeight: 26, fontWeight: fonts.bold, fontVariant: ['tabular-nums'] },
  title: { fontFamily: fonts.family, fontSize: 26, lineHeight: 34, fontWeight: fonts.bold },
  heading: { fontFamily: fonts.family, fontSize: 18, lineHeight: 26, fontWeight: fonts.bold },
  body: { fontFamily: fonts.family, fontSize: 16, lineHeight: 24, fontWeight: fonts.regular },
  label: { fontFamily: fonts.family, fontSize: 14, lineHeight: 20, fontWeight: fonts.medium },
  small: { fontFamily: fonts.family, fontSize: 14, lineHeight: 20, fontWeight: fonts.regular },
  caption: { fontFamily: fonts.family, fontSize: 12, lineHeight: 16, fontWeight: fonts.regular },
} satisfies Record<string, TextStyle>;

/** Card tutor name (`type.heading`) vs profile hero name (`type.title`) for expand flight scale. */
export const tutorCardNameFontSize = type.heading.fontSize as number;
export const tutorHeroNameFontSize = type.title.fontSize as number;

export const shadow = {
  card: '0 1px 2px rgba(30, 26, 107, 0.06), 0 4px 12px rgba(30, 26, 107, 0.06)',
  raised: '0 2px 6px rgba(30, 26, 107, 0.12)',
  // Depth system: layered indigo-tinted shadows plus a 1px light inner edge.
  lifted: '0 1px 2px rgba(30, 26, 107, 0.05), 0 10px 28px -12px rgba(30, 26, 107, 0.22)',
  float: '0 -1px 0 rgba(30, 26, 107, 0.06), 0 -12px 32px -16px rgba(30, 26, 107, 0.28)',
  sheet: '0 -8px 40px rgba(17, 14, 48, 0.22)',
  innerLight: 'inset 0 0 0 1px rgba(255, 255, 255, 0.22)',
};

export const ui = {
  screen: { padding: space.lg, gap: space.md, maxWidth: 640, width: '100%', alignSelf: 'center' },
  title: { ...type.title, color: colors.text },
  heading: { ...type.heading, color: colors.text },
  text: { ...type.body, color: colors.text },
  muted: { ...type.small, color: colors.muted },
  error: { ...type.small, color: colors.danger },
  success: { ...type.body, color: colors.success },
  card: {
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radius.lg,
    padding: space.lg,
    gap: 6,
    backgroundColor: colors.background,
    boxShadow: shadow.card,
  },
  row: { flexDirection: 'row', flexWrap: 'wrap', gap: space.sm, alignItems: 'center' },
  link: { ...type.body, fontWeight: fonts.medium, color: colors.primary },
} satisfies Record<string, ViewStyle | TextStyle>;
