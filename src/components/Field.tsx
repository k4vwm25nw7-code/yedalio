import { useState } from 'react';
import { StyleSheet, Text, TextInput, View, type TextInputProps } from 'react-native';

import { colors, radius, space, type } from './theme';

type Props = TextInputProps & { label: string; hint?: string; error?: string };

export function Field({ label, hint, error, style, onFocus, onBlur, ...input }: Props) {
  const [focused, setFocused] = useState(false);
  return (
    <View style={styles.wrap}>
      <Text style={styles.label}>{label}</Text>
      <TextInput
        placeholderTextColor={colors.muted}
        accessibilityLabel={label}
        aria-invalid={!!error}
        style={[
          styles.input,
          input.multiline && styles.multiline,
          focused && styles.focused,
          error ? styles.invalid : null,
          style,
        ]}
        onFocus={(e) => {
          setFocused(true);
          onFocus?.(e);
        }}
        onBlur={(e) => {
          setFocused(false);
          onBlur?.(e);
        }}
        {...input}
      />
      {error ? <Text style={styles.error}>{error}</Text> : hint ? <Text style={styles.hint}>{hint}</Text> : null}
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { gap: space.xs + 2 },
  label: { ...type.label, color: colors.text },
  input: {
    ...type.body,
    minHeight: 48,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radius.md,
    paddingHorizontal: space.md,
    paddingVertical: space.sm,
    color: colors.text,
    backgroundColor: colors.surface,
    textAlign: 'right',
  },
  focused: {
    borderColor: colors.primary,
    backgroundColor: colors.background,
    boxShadow: `0 0 0 3px ${colors.primaryTint}`,
    outlineWidth: 0,
  },
  invalid: { borderColor: colors.danger },
  multiline: { minHeight: 104, textAlignVertical: 'top' },
  hint: { ...type.caption, color: colors.muted },
  error: { ...type.caption, fontSize: 13, color: colors.danger },
});
