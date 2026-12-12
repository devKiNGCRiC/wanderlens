/**
 * Route: /reset-password, enter the emailed code and a new password.
 *
 * Purpose: step two of the forgot-password flow. forgot-password.tsx sets
 * `recoveryEmail` in AuthProvider, and app/_layout.tsx puts this screen in its
 * own `<Stack.Protected guard={inRecovery}>` block, which takes priority over
 * every other guard.
 *
 * How it works:
 * - Submitting checks the code with `supabase.auth.verifyOtp`, which signs the
 *   user in, then sets the password with `supabase.auth.updateUser`.
 * - A code only works once. If it was accepted but the password was refused,
 *   `verified` stays true and the next try only sets the password.
 * - Success and Cancel both end with `completePasswordRecovery()`. That flips
 *   the guard in _layout, so the router moves the user to the app (or to
 *   login). This screen never navigates by itself.
 *
 * Why a code and not a link: see `recoveryEmail` in context/AuthProvider.tsx.
 */
import { useState } from 'react';
import { StyleSheet } from 'react-native';
import { supabase } from '@/lib/supabase';
import { theme } from '@/constants/theme';
import { useAuth } from '@/context/AuthProvider';
import { AuthScreen } from '@/components/AuthScreen';
import { TextField } from '@/components/TextField';
import { Button } from '@/components/Button';
import { friendlyError } from '@/lib/friendlyError';
import { PASSWORD_MIN_LENGTH } from '@/lib/validation';
import { useToast } from '@/context/ToastProvider';

export default function ResetPassword() {
  const toast = useToast();
  const { recoveryEmail, completePasswordRecovery } = useAuth();
  const [code, setCode] = useState('');
  const [verified, setVerified] = useState(false);
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [codeError, setCodeError] = useState<string | null>(null);
  const [passwordError, setPasswordError] = useState<string | null>(null);
  const [confirmError, setConfirmError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [resending, setResending] = useState(false);

  async function handleSubmit() {
    if (!recoveryEmail || saving) return;
    const codeErr = !verified && !code ? 'Enter the code from the email.' : null;
    const pErr = password.length < PASSWORD_MIN_LENGTH ? `Use at least ${PASSWORD_MIN_LENGTH} characters.` : null;
    const cErr = !pErr && password !== confirmPassword ? "The two passwords don't match." : null;
    setCodeError(codeErr);
    setPasswordError(pErr);
    setConfirmError(cErr);
    if (codeErr || pErr || cErr) return;

    setSaving(true);
    if (!verified) {
      const { error } = await supabase.auth.verifyOtp({ email: recoveryEmail, token: code, type: 'recovery' });
      if (error) {
        setSaving(false);
        setCodeError(friendlyError(error, "Couldn't check that code. Try again."));
        return;
      }
      setVerified(true);
    }
    const { error } = await supabase.auth.updateUser({ password });
    setSaving(false);
    if (error) {
      setPasswordError(friendlyError(error, "Couldn't update your password. Try again."));
      return;
    }
    toast.success("Password updated. You're signed in.");
    completePasswordRecovery();
  }

  async function handleResend() {
    if (!recoveryEmail) return;
    setResending(true);
    const { error } = await supabase.auth.resetPasswordForEmail(recoveryEmail);
    setResending(false);
    // Same message either way, so it can't reveal who has an account.
    if (error) console.warn('resetPasswordForEmail failed:', error.message);
    toast.success('If that address has an account, a new code is on its way. It can take a minute.');
  }

  /** Abandons the reset. An accepted code has signed the user in, so undo that first. */
  async function handleCancel() {
    if (verified) await supabase.auth.signOut();
    completePasswordRecovery();
  }

  return (
    <AuthScreen
      title="Set a new password"
      subtitle={verified ? undefined : `If there's an account for ${recoveryEmail ?? 'that address'}, we've emailed it a code.`}
    >
      {!verified && (
        <TextField
          label="Code from the email"
          placeholder="Enter the code"
          value={code}
          onChangeText={(v) => { setCode(v.replace(/\D/g, '')); setCodeError(null); }}
          error={codeError}
          keyboardType="number-pad"
          autoComplete="one-time-code"
          textContentType="oneTimeCode"
        />
      )}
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
      {!verified && <Button label="Send a new code" variant="ghost" haptic={false} loading={resending} disabled={saving} onPress={handleResend} style={styles.secondary} />}
      <Button label="Cancel" variant="ghost" haptic={false} disabled={saving} onPress={handleCancel} style={styles.secondary} />
    </AuthScreen>
  );
}

const styles = StyleSheet.create({
  submit: { marginTop: theme.space[6] },
  secondary: { marginTop: theme.space[3] },
});
