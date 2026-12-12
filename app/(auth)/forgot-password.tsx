/**
 * Route: /forgot-password, request a password-reset code.
 *
 * Purpose: step one of password recovery. Sits in the (auth) group under
 * guard 4 of app/_layout.tsx and is opened from the login screen.
 *
 * How it works:
 * - Asks Supabase to email a reset code, then calls startPasswordRecovery(),
 *   which turns on the recovery guard in app/_layout.tsx and shows
 *   app/reset-password.tsx, where the code and new password are entered.
 * - "I already have a code" skips the email, for when Android closed the app
 *   while the user was reading their inbox.
 * - It behaves the same whether or not the address has an account, so the
 *   screen can't be used to find out who is registered.
 * - The "Reset password" email template in Supabase must contain
 *   {{ .Token }}; without it the email has no code.
 */
import { useState } from 'react';
import { StyleSheet } from 'react-native';
import { useRouter } from 'expo-router';
import { supabase } from '@/lib/supabase';
import { theme } from '@/constants/theme';
import { AuthScreen } from '@/components/AuthScreen';
import { TextField } from '@/components/TextField';
import { Button } from '@/components/Button';
import { looksLikeEmail } from '@/lib/validation';
import { useAuth } from '@/context/AuthProvider';

export default function ForgotPassword() {
  const router = useRouter();
  const { startPasswordRecovery } = useAuth();
  const [email, setEmail] = useState('');
  const [emailError, setEmailError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  /** Flags an empty or malformed address under the field; true if it's usable. */
  function checkEmail() {
    const err = !email.trim() ? 'Enter the email address on your account.' : !looksLikeEmail(email) ? "That doesn't look like an email address." : null;
    setEmailError(err);
    return !err;
  }

  async function handleSend() {
    if (!checkEmail()) return;
    setLoading(true);
    const { error } = await supabase.auth.resetPasswordForEmail(email.trim());
    setLoading(false);
    // Deliberately moves on either way (see header); the cause is logged for
    // debugging only, without the address.
    if (error) console.warn('resetPasswordForEmail failed:', error.message);
    startPasswordRecovery(email.trim());
  }

  return (
    <AuthScreen title="Reset your password" subtitle="Enter your email and we'll send you a code to set a new one.">
      <TextField
        label="Email"
        placeholder="you@example.com"
        value={email}
        onChangeText={(v) => { setEmail(v); setEmailError(null); }}
        error={emailError}
        autoCapitalize="none"
        autoCorrect={false}
        keyboardType="email-address"
        autoComplete="email"
        textContentType="emailAddress"
        returnKeyType="send"
        onSubmitEditing={handleSend}
      />
      <Button label="Send code" onPress={handleSend} loading={loading} style={styles.submit} />
      <Button label="I already have a code" variant="ghost" haptic={false} disabled={loading} onPress={() => { if (checkEmail()) startPasswordRecovery(email.trim()); }} style={styles.back} />
      <Button label="Back to log in" variant="ghost" haptic={false} onPress={() => router.back()} style={styles.back} />
    </AuthScreen>
  );
}

const styles = StyleSheet.create({
  submit: { marginTop: theme.space[6] },
  back: { marginTop: theme.space[3] },
});
