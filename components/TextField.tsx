/**
 * TextField, the app's labelled text input.
 *
 * Purpose: every form field used to be a bare TextInput with a 4pt corner
 * (next to 14pt buttons), no focus state, and errors shown in popups. This
 * gives one field with:
 * - a label (and an "optional" marker), and the same 14pt radius as Button;
 * - a gold border while focused, an ember border plus a message under the
 *   field when `error` is set, or a muted / success `hint` otherwise;
 * - `secure` for passwords, with a show/hide eye toggle;
 * - `prefix` (e.g. "@" for usernames) and a `right` slot (e.g. a spinner);
 * - the ref forwarded to the TextInput, so forms can move focus to the next
 *   field on "next".
 * Screen readers hear the label, then the error or hint.
 */
import { forwardRef, useState, type ReactNode } from 'react';
import { Pressable, StyleSheet, Text, TextInput, View, type TextInputProps } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { theme } from '@/constants/theme';

type Props = Omit<TextInputProps, 'style' | 'placeholderTextColor' | 'secureTextEntry'> & {
  label?: string;
  optional?: boolean;
  error?: string | null;
  hint?: string | null;
  hintTone?: 'muted' | 'success';
  secure?: boolean;
  prefix?: string;
  right?: ReactNode;
};

export const TextField = forwardRef<TextInput, Props>(function TextField(
  { label, optional, error, hint, hintTone = 'muted', secure, prefix, right, onFocus, onBlur, ...input },
  ref,
) {
  const [focused, setFocused] = useState(false);
  const [revealed, setRevealed] = useState(false);
  const message = error || hint;

  return (
    <View style={styles.wrap}>
      {label ? (
        <Text style={styles.label}>
          {label}
          {optional ? <Text style={styles.optional}>  optional</Text> : null}
        </Text>
      ) : null}
      <View style={[styles.box, focused && styles.boxFocused, !!error && styles.boxError]}>
        {prefix ? <Text style={styles.prefix}>{prefix}</Text> : null}
        <TextInput
          ref={ref}
          {...input}
          style={styles.input}
          placeholderTextColor={theme.color.muted}
          selectionColor={theme.color.gold}
          cursorColor={theme.color.gold}
          secureTextEntry={secure && !revealed}
          autoCapitalize={secure ? 'none' : input.autoCapitalize}
          autoCorrect={secure ? false : input.autoCorrect}
          accessibilityLabel={input.accessibilityLabel ?? label}
          accessibilityHint={error ?? hint ?? input.accessibilityHint}
          onFocus={(e) => { setFocused(true); onFocus?.(e); }}
          onBlur={(e) => { setFocused(false); onBlur?.(e); }}
        />
        {right}
        {secure ? (
          <Pressable
            onPress={() => setRevealed((v) => !v)}
            hitSlop={12}
            style={styles.eye}
            accessibilityRole="button"
            accessibilityLabel={revealed ? 'Hide password' : 'Show password'}
          >
            <Ionicons name={revealed ? 'eye-off-outline' : 'eye-outline'} size={19} color={theme.color.muted} />
          </Pressable>
        ) : null}
      </View>
      {message ? (
        <View style={styles.messageRow}>
          {error ? <Ionicons name="alert-circle" size={14} color={theme.color.ember} /> : null}
          <Text style={[styles.message, error ? styles.messageError : hintTone === 'success' && styles.messageSuccess]}>{message}</Text>
        </View>
      ) : null}
    </View>
  );
});

const styles = StyleSheet.create({
  wrap: { marginTop: theme.space[4] },
  label: { fontFamily: theme.font.body, fontSize: theme.type.small, color: theme.color.cream, marginBottom: theme.space[2] },
  optional: { fontFamily: theme.font.bodyRegular, fontSize: theme.type.caption, color: theme.color.muted },
  box: {
    flexDirection: 'row', alignItems: 'center', minHeight: 50, paddingHorizontal: 14,
    backgroundColor: theme.color.surface, borderRadius: theme.radius.md, borderWidth: 1, borderColor: theme.color.surface2,
  },
  boxFocused: { borderColor: theme.color.gold },
  boxError: { borderColor: theme.color.ember },
  prefix: { fontFamily: theme.font.mono, fontSize: theme.type.body, color: theme.color.muted, marginRight: 2 },
  input: { flex: 1, paddingVertical: 13, color: theme.color.cream, fontFamily: theme.font.bodyRegular, fontSize: theme.type.body },
  eye: { marginLeft: theme.space[2] },
  messageRow: { flexDirection: 'row', alignItems: 'center', gap: 5, marginTop: 6 },
  message: { flex: 1, fontFamily: theme.font.bodyRegular, fontSize: theme.type.caption, color: theme.color.muted },
  messageError: { color: theme.color.ember },
  messageSuccess: { color: theme.color.success },
});
