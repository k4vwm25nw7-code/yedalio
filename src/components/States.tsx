import { ActivityIndicator, Image, StyleSheet, Text, View } from 'react-native';

import { Button } from './Button';
import { colors, radius, space, type } from './theme';

const logo = require('@/assets/images/logo.png');

export function LoadingState() {
  return (
    <View style={styles.loading}>
      <ActivityIndicator size="large" color={colors.primary} />
    </View>
  );
}

export function EmptyState({ title, hint }: { title: string; hint?: string }) {
  return (
    <View style={styles.empty}>
      <Image source={logo} style={styles.mark} />
      <Text style={styles.title}>{title}</Text>
      {hint ? <Text style={styles.hint}>{hint}</Text> : null}
    </View>
  );
}

export function ErrorState({ message, onRetry }: { message: string; onRetry?: () => void }) {
  return (
    <View style={styles.error}>
      <Text style={styles.errorText}>{message}</Text>
      {onRetry ? <Button title="נסו שוב" variant="secondary" onPress={onRetry} /> : null}
    </View>
  );
}

const styles = StyleSheet.create({
  loading: { paddingVertical: space.xl, alignItems: 'center' },
  empty: {
    alignItems: 'center',
    gap: space.sm,
    paddingVertical: space.lg,
    paddingHorizontal: space.lg,
    borderRadius: radius.lg,
    backgroundColor: colors.surface,
  },
  mark: { width: 40, height: 40, opacity: 0.35 },
  title: { ...type.body, color: colors.muted, textAlign: 'center' },
  hint: { ...type.small, color: colors.muted, textAlign: 'center' },
  error: {
    gap: space.md,
    padding: space.lg,
    borderRadius: radius.lg,
    backgroundColor: colors.dangerTint,
    alignItems: 'flex-start',
  },
  errorText: { ...type.body, color: colors.danger },
});
