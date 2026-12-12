import type { TextStyle, ViewStyle } from 'react-native';

// Design tokens. Import-free at runtime so node can load it in unit tests.
export const colors = {
  brandDeep: '#1E1A6B',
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
};

// CSS value for the web-only backgroundImage style; always set a backgroundColor fallback.
export const gradient = `linear-gradient(135deg, ${colors.brandDeep}, ${colors.primary})`;

export const space = { xs: 4, sm: 8, md: 12, lg: 16, xl: 24 };

export const radius = { sm: 8, md: 12, lg: 16, pill: 999 };

// Heebo is loaded with weights 400/500/700 only (see _layout.tsx).
export const fonts = {
  family: 'Heebo, system-ui, sans-serif',
  regular: '400',
  medium: '500',
  bold: '700',
} as const;

export const type = {
  title: { fontFamily: fonts.family, fontSize: 26, lineHeight: 34, fontWeight: fonts.bold },
  heading: { fontFamily: fonts.family, fontSize: 18, lineHeight: 26, fontWeight: fonts.bold },
  body: { fontFamily: fonts.family, fontSize: 16, lineHeight: 24, fontWeight: fonts.regular },
  label: { fontFamily: fonts.family, fontSize: 14, lineHeight: 20, fontWeight: fonts.medium },
  small: { fontFamily: fonts.family, fontSize: 14, lineHeight: 20, fontWeight: fonts.regular },
  caption: { fontFamily: fonts.family, fontSize: 12, lineHeight: 16, fontWeight: fonts.regular },
} satisfies Record<string, TextStyle>;

export const shadow = {
  card: '0 1px 2px rgba(30, 26, 107, 0.06), 0 4px 12px rgba(30, 26, 107, 0.06)',
  raised: '0 2px 6px rgba(30, 26, 107, 0.12)',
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
