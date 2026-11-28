/**
 * Route: /reset-password, "Set a new password" screen reached from the
 * password-recovery email link.
 *
 * Purpose: finishes the forgot-password flow. When the user taps the link in
 * Supabase's recovery email, AuthProvider parses the access/refresh tokens out
 * of the deep link into `recoveryTokens`. app/_layout.tsx puts this screen in
 * its own `<Stack.Protected guard={inRecovery}>` block, which takes priority
 * over every other guard, so the user lands here even if already signed in.
 *
 * How it works:
 * - On mount, calls `supabase.auth.setSession(recoveryTokens)` to sign in with
 *   the one-time recovery tokens; until that resolves a spinner is shown.
 * - Submitting calls `supabase.auth.updateUser({ password })`, which changes
 *   the password of the now-signed-in user.
 * - Success, an expired link, or Cancel all end with
 *   `completePasswordRecovery()`, which clears `recoveryTokens`. That flips the
 *   guard in _layout, so the router moves the user to the app (or to login if
 *   Cancel signed them out). This screen never navigates by itself.
 *
 * Why: the recovery state is kept separate from `session` (see the comment on
 * `recoveryTokens` in context/AuthProvider.tsx) so that establishing a session
 * here doesn't look like a normal login and skip the password step.
 */
import { useEffect, useState } from 'react';
import { ActivityIndicator, Alert, StyleSheet } from 'react-native';
import { supabase } from '@/lib/supabase';
import { theme } from '@/constants/theme';
import { useAuth } from '@/context/AuthProvider';
import { AuthScreen } from '@/components/AuthScreen';
import { TextField } from '@/components/TextField';
import { Button } from '@/components/Button';
import { friendlyError } from '@/lib/friendlyError';
import { useToast } from '@/context/ToastProvider';

const PASSWORD_MIN_LENGTH = 6;

/**
 * Reset-password screen. Exchanges the recovery tokens for a session, then
 * lets the user enter and confirm a new password. Problems show under the
 * fields; success shows a toast (it survives the redirect into the app).
 */
export default function ResetPassword() {
  const toast = useToast();
  const { recoveryTokens, completePasswordRecovery } = useAuth();
  const [ready, setReady] = useState(false);
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [passwordError, setPasswordError] = useState<string | null>(null);
  const [confirmError, setConfirmError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  // Sign in with the one-time recovery tokens. An expired or reused link
  // fails here; the user must acknowledge that before leaving, so it stays an Alert.
  useEffect(() => {
    if (!recoveryTokens) return;
    supabase.auth.setSession(recoveryTokens).then(({ error }) => {
      if (error) {
        Alert.alert('Link expired', 'This password reset link is no longer valid. Request a new one.', [
          { text: 'OK', onPress: completePasswordRecovery },
        ]);
        return;
      }
      setReady(true);
    });
  // completePasswordRecovery comes from AuthProvider; the tokens are the real trigger.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [recoveryTokens]);

  async function handleSubmit() {
    const pErr = password.length < PASSWORD_MIN_LENGTH ? `Use at least ${PASSWORD_MIN_LENGTH} characters.` : null;
    const cErr = !pErr && password !== confirmPassword ? "The two passwords don't match." : null;
    setPasswordError(pErr);
    setConfirmError(cErr);
    if (pErr || cErr) return;
    setSaving(true);
    const { error } = await supabase.auth.updateUser({ password });
    setSaving(false);
    if (error) {
      toast.error(friendlyError(error, "Couldn't update your password. Try again."));
      return;
    }
    toast.success("Password updated. You're signed in.");
    completePasswordRecovery();
  }

  /** Abandons recovery: signs out of the recovery session, then clears recovery state. */
  function handleCancel() {
    supabase.auth.signOut().finally(completePasswordRecovery);
  }

  return (
    <AuthScreen title="Set a new password">
      {!ready ? (
        <ActivityIndicator color={theme.color.gold} style={styles.spinner} accessibilityLabel="Checking your reset link" />
      ) : (
        <>
          <TextField
            label="New password"
            placeholder={`At least ${PASSWORD_MIN_LENGTH} characters`}
            value={password}
            onChangeText={(v) => { setPassword(v); setPasswordError(null); }}
            error={passwordError}
            secure
            autoComplete="new-password"
            textContentType="newPassword"
          />
          <TextField
            label="Confirm password"
            placeholder="Type it again"
            value={confirmPassword}
            onChangeText={(v) => { setConfirmPassword(v); setConfirmError(null); }}
            error={confirmError}
            secure
            autoComplete="new-password"
            textContentType="newPassword"
            returnKeyType="go"
            onSubmitEditing={handleSubmit}
          />
          <Button label="Update password" onPress={handleSubmit} loading={saving} style={styles.submit} />
          <Button label="Cancel" variant="ghost" haptic={false} disabled={saving} onPress={handleCancel} style={styles.cancel} />
        </>
      )}
    </AuthScreen>
  );
}

const styles = StyleSheet.create({
  spinner: { marginTop: theme.space[8] },
  submit: { marginTop: theme.space[6] },
  cancel: { marginTop: theme.space[3] },
});
