/**
 * Route: /login, the email + password sign-in screen.
 *
 * Purpose: the default landing screen for signed-out users. It sits in the
 * (auth) group under guard 4 of app/_layout.tsx.
 *
 * How it works:
 * - Keeps the email, password and a loading flag in local state.
 * - Problems with the input (empty, not an email) show under the field
 *   itself, not in a popup, and clear as soon as the field is edited.
 * - Calls supabase.auth.signInWithPassword. On success it does NOT navigate:
 *   AuthProvider's onAuthStateChange listener picks up the new session, the
 *   guards in app/_layout.tsx re-evaluate, and expo-router moves the user to
 *   onboarding or the tabs automatically.
 * - A server failure (wrong password, offline) shows as a toast, in words
 *   from friendlyError.
 * - Fields carry autofill hints so password managers can fill them, and the
 *   keyboard's "next" / "go" keys move through the form.
 */
import { useRef, useState } from 'react';
import { StyleSheet, Text, View, type TextInput } from 'react-native';
import { Link } from 'expo-router';
import { supabase } from '@/lib/supabase';
import { theme } from '@/constants/theme';
import { AuthScreen } from '@/components/AuthScreen';
import { TextField } from '@/components/TextField';
import { Button } from '@/components/Button';
import { friendlyError } from '@/lib/friendlyError';
import { looksLikeEmail } from '@/lib/validation';
import { useToast } from '@/context/ToastProvider';

export default function Login() {
  const toast = useToast();
  const passwordRef = useRef<TextInput>(null);
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [emailError, setEmailError] = useState<string | null>(null);
  const [passwordError, setPasswordError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  /** Checks the fields in place, then signs in with Supabase Auth. */
  async function handleLogin() {
    const eErr = !email.trim() ? 'Enter your email.' : !looksLikeEmail(email) ? "That doesn't look like an email address." : null;
    const pErr = !password ? 'Enter your password.' : null;
    setEmailError(eErr);
    setPasswordError(pErr);
    if (eErr || pErr) return;
    setLoading(true);
    const { error } = await supabase.auth.signInWithPassword({ email: email.trim(), password });
    setLoading(false);
    if (error) toast.error(friendlyError(error, "Couldn't log you in. Try again."));
  }

  return (
    <AuthScreen title="Welcome back">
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
        returnKeyType="next"
        onSubmitEditing={() => passwordRef.current?.focus()}
        submitBehavior="submit"
      />
      <TextField
        ref={passwordRef}
        label="Password"
        placeholder="Your password"
        value={password}
        onChangeText={(v) => { setPassword(v); setPasswordError(null); }}
        error={passwordError}
        secure
        autoComplete="current-password"
        textContentType="password"
        returnKeyType="go"
        onSubmitEditing={handleLogin}
      />
      <View style={styles.forgotRow}>
        <Link href="/(auth)/forgot-password" style={styles.linkSmall}>Forgot password?</Link>
      </View>

      <Button label="Log in" onPress={handleLogin} loading={loading} style={styles.submit} />

      <Text style={styles.footer}>
        New to Wanderlens?{' '}
        <Link href="/(auth)/signup" style={styles.link}>Create an account</Link>
      </Text>
    </AuthScreen>
  );
}

const styles = StyleSheet.create({
  forgotRow: { alignItems: 'flex-end', marginTop: theme.space[3] },
  linkSmall: { fontFamily: theme.font.body, fontSize: theme.type.small, color: theme.color.gold, paddingVertical: theme.space[1] },
  submit: { marginTop: theme.space[6] },
  footer: { fontFamily: theme.font.bodyRegular, fontSize: theme.type.small, color: theme.color.muted, textAlign: 'center', marginTop: theme.space[6] },
  link: { fontFamily: theme.font.body, color: theme.color.gold },
});
