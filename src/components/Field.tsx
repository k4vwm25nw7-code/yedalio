import { useState } from 'react';
import { StyleSheet, Text, TextInput, View, type TextInputProps } from 'react-native';

import { colors, radius, space, type } from './theme';

type Props = TextInputProps & { label: string; hint?: string };

export function Field({ label, hint, style, onFocus, onBlur, ...input }: Props) {
  const [focused, setFocused] = useState(false);
  return (
    <View style={styles.wrap}>
      <Text style={styles.label}>{label}</Text>
      <TextInput
        placeholderTextColor={colors.muted}
        style={[styles.input, input.multiline && styles.multiline, focused && styles.focused, style]}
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
      {hint ? <Text style={styles.hint}>{hint}</Text> : null}
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { gap: space.xs },
  label: { ...type.label, color: colors.text },
  input: {
    ...type.body,
    minHeight: 44,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radius.md,
    paddingHorizontal: space.md,
    paddingVertical: space.sm,
    color: colors.text,
    backgroundColor: colors.background,
    textAlign: 'right',
  },
  focused: { borderColor: colors.primary, boxShadow: `0 0 0 3px ${colors.primaryTint}`, outlineWidth: 0 },
  multiline: { minHeight: 96, textAlignVertical: 'top' },
  hint: { ...type.caption, color: colors.muted },
});
