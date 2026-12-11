import { StyleSheet } from 'react-native';

export const colors = {
  primary: '#1F6FEB',
  text: '#1B1F24',
  muted: '#57606A',
  border: '#D0D7DE',
  surface: '#F6F8FA',
  background: '#FFFFFF',
  danger: '#CF222E',
  success: '#1A7F37',
  warning: '#9A6700',
};

export const ui = StyleSheet.create({
  screen: { padding: 16, gap: 12, maxWidth: 640, width: '100%', alignSelf: 'center' },
  title: { fontSize: 24, fontWeight: '700', color: colors.text },
  heading: { fontSize: 18, fontWeight: '600', color: colors.text },
  text: { fontSize: 16, color: colors.text, lineHeight: 24 },
  muted: { fontSize: 14, color: colors.muted },
  error: { fontSize: 14, color: colors.danger },
  success: { fontSize: 16, color: colors.success },
  card: {
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: 12,
    padding: 12,
    gap: 6,
    backgroundColor: colors.background,
  },
  row: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, alignItems: 'center' },
  link: { color: colors.primary, fontSize: 16 },
});
