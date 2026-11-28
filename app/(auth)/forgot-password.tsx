/**
 * Route: /forgot-password, request a password-reset email.
 *
 * Purpose: step one of password recovery. Sits in the (auth) group under
 * guard 4 of app/_layout.tsx and is opened from the login screen.
 *
 * How it works:
 * - Calls supabase.auth.resetPasswordForEmail with a redirect URL built by
 *   expo-linking that points back into this app at /reset-password.
 * - Tapping the emailed link opens the app; AuthProvider parses the recovery
 *   tokens from that URL, which turns on the recovery guard in
 *   app/_layout.tsx and shows app/reset-password.tsx.
 * - After sending, the form is swapped for a neutral confirmation message.
 *   It says the same thing whether or not the address has an account, so the
 *   screen can't be used to find out who is registered.
 * - An empty or malformed address is flagged under the field.
 */
import { useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { useRouter } from 'expo-router';
import * as Linking from 'expo-linking';
import { Ionicons } from '@expo/vector-icons';
import { supabase } from '@/lib/supabase';
import { theme } from '@/constants/theme';
import { AuthScreen } from '@/components/AuthScreen';
import { TextField } from '@/components/TextField';
import { Button } from '@/components/Button';
import { looksLikeEmail } from '@/lib/validation';

export default function ForgotPassword() {
  const router = useRouter();
  const [email, setEmail] = useState('');
  const [emailError, setEmailError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [sent, setSent] = useState(false);

  async function handleSend() {
    const err = !email.trim() ? 'Enter the email address on your account.' : !looksLikeEmail(email) ? "That doesn't look like an email address." : null;
    setEmailError(err);
    if (err) return;
    setLoading(true);
    const { error } = await supabase.auth.resetPasswordForEmail(email.trim(), {
      redirectTo: Linking.createURL('reset-password'),
    });
    setLoading(false);
    // Deliberately the same confirmation either way (see header); the cause is
    // logged for debugging only, without the address.
    if (error) console.warn('resetPasswordForEmail failed:', error.message);
    setSent(true);
  }

  return (
    <AuthScreen
      title={sent ? 'Check your inbox' : 'Reset your password'}
      subtitle={sent ? undefined : "Enter your email and we'll send you a link to set a new one."}
    >
      {sent ? (
        <View style={styles.sentCard} accessible accessibilityLiveRegion="polite">
          <Ionicons name="mail-open-outline" size={28} color={theme.color.gold} />
          <Text style={styles.sentText}>
            If there&apos;s an account for <Text style={styles.sentEmail}>{email.trim()}</Text>, a reset link is on its way. Open it on this phone.
          </Text>
        </View>
      ) : (
        <>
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
          <Button label="Send reset link" onPress={handleSend} loading={loading} style={styles.submit} />
        </>
      )}
      <Button label="Back to log in" variant="ghost" haptic={false} onPress={() => router.back()} style={styles.back} />
    </AuthScreen>
  );
}

const styles = StyleSheet.create({
  submit: { marginTop: theme.space[6] },
  back: { marginTop: theme.space[3] },
  sentCard: {
    alignItems: 'center', gap: theme.space[3], marginTop: theme.space[4], padding: theme.space[5],
    borderRadius: theme.radius.md, backgroundColor: theme.color.surface, borderWidth: 1, borderColor: theme.color.surface2,
  },
  sentText: { fontFamily: theme.font.bodyRegular, fontSize: theme.type.body, lineHeight: 22, color: theme.color.cream, textAlign: 'center' },
  sentEmail: { fontFamily: theme.font.body, color: theme.color.gold },
});
