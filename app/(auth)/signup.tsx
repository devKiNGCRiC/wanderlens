/**
 * Route: /signup, the create-account screen.
 *
 * Purpose: lets a new user register with full name, username, email and
 * password. Sits in the (auth) group under guard 4 of app/_layout.tsx and is
 * reached from the "Create an account" link on the login screen.
 *
 * How it works:
 * - Checks username availability live as the user types: after a 500 ms
 *   pause it asks the `is_username_available` RPC (profiles themselves are
 *   only readable once signed in). The result shows under the field.
 * - Every problem (missing field, bad email, short password, taken
 *   username) shows under its own field, not in a popup, and clears as the
 *   field is edited.
 * - Calls supabase.auth.signUp, passing full_name and username as user
 *   metadata. The `handle_new_user` database trigger uses that metadata to
 *   create the user's `profiles` row (see .claude/rules/supabase.md).
 * - On success the form is replaced by a "check your inbox" panel naming
 *   the address; it does not navigate. Once a session exists, the guards in
 *   app/_layout.tsx route the user to onboarding.
 *
 * Gotchas: the live username check is a UX hint only. Two people can still
 * race for the same name; uniqueness has to be enforced by the database.
 */
import { useEffect, useRef, useState } from 'react';
import { ActivityIndicator, StyleSheet, Text, View, type TextInput } from 'react-native';
import { Link, useRouter } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { supabase } from '@/lib/supabase';
import { theme } from '@/constants/theme';
import { AuthScreen } from '@/components/AuthScreen';
import { TextField } from '@/components/TextField';
import { Button } from '@/components/Button';
import { looksLikeEmail, usernameProblem, PASSWORD_MIN_LENGTH, USERNAME_MAX_LENGTH } from '@/lib/validation';
import { USERNAME_MIN_LENGTH } from '@/lib/profiles';
import { friendlyError } from '@/lib/friendlyError';
import { useToast } from '@/context/ToastProvider';

/** Live username check: idle (empty), too short, not allowed, checking, or the RPC's answer. */
type UsernameStatus = 'idle' | 'short' | 'invalid' | 'checking' | 'available' | 'taken';
type Errors = Partial<Record<'name' | 'username' | 'email' | 'password', string>>;

export default function SignUp() {
  const toast = useToast();
  const router = useRouter();
  const usernameRef = useRef<TextInput>(null);
  const emailRef = useRef<TextInput>(null);
  const passwordRef = useRef<TextInput>(null);
  const [fullName, setFullName] = useState('');
  const [username, setUsername] = useState('');
  const [usernameStatus, setUsernameStatus] = useState<UsernameStatus>('idle');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [errors, setErrors] = useState<Errors>({});
  const [loading, setLoading] = useState(false);
  // The address a confirmation link was sent to; non-null swaps the form for the "check your inbox" panel.
  const [sentTo, setSentTo] = useState<string | null>(null);

  // Debounced username check; each keystroke cancels the previous pending one.
  useEffect(() => {
    const clean = username.trim().toLowerCase();
    if (clean.length === 0) { setUsernameStatus('idle'); return; }
    if (clean.length < USERNAME_MIN_LENGTH) { setUsernameStatus('short'); return; }
    if (usernameProblem(clean)) { setUsernameStatus('invalid'); return; }
    setUsernameStatus('checking');
    let cancelled = false;
    const timeout = setTimeout(async () => {
      const { data, error } = await supabase.rpc('is_username_available', { p_username: clean });
      // A failed check leaves the status idle; the database still enforces uniqueness on save.
      if (!cancelled) setUsernameStatus(error ? 'idle' : data ? 'available' : 'taken');
    }, 500);
    return () => { cancelled = true; clearTimeout(timeout); };
  }, [username]);

  const clear = (key: keyof Errors) => setErrors((e) => (e[key] ? { ...e, [key]: undefined } : e));

  async function handleSignUp() {
    const next: Errors = {};
    if (!fullName.trim()) next.name = 'Enter your name.';
    if (!username.trim()) next.username = 'Choose a username.';
    else if (usernameProblem(username.trim().toLowerCase())) next.username = usernameProblem(username.trim().toLowerCase())!;
    else if (usernameStatus === 'taken') next.username = 'That username is taken. Try another.';
    if (!email.trim()) next.email = 'Enter your email.';
    else if (!looksLikeEmail(email)) next.email = "That doesn't look like an email address.";
    if (!password) next.password = 'Choose a password.';
    else if (password.length < PASSWORD_MIN_LENGTH) next.password = `Use at least ${PASSWORD_MIN_LENGTH} characters.`;
    setErrors(next);
    if (Object.keys(next).length > 0) return;

    setLoading(true);
    const { error } = await supabase.auth.signUp({
      email: email.trim(),
      password,
      options: { data: { full_name: fullName.trim(), username: username.trim().toLowerCase() } },
    });
    setLoading(false);
    if (error) toast.error(friendlyError(error, "Couldn't create your account. Try again."));
    else setSentTo(email.trim());
  }

  if (sentTo) {
    return (
      <AuthScreen title="Check your inbox">
        <View style={styles.sentCard} accessible accessibilityLiveRegion="polite">
          <Ionicons name="mail-open-outline" size={28} color={theme.color.gold} />
          <Text style={styles.sentText}>
            We sent a confirmation link to <Text style={styles.sentEmail}>{sentTo}</Text>. Open it on this phone to finish setting up your account.
          </Text>
        </View>
        <Button label="Back to log in" variant="secondary" style={styles.submit} haptic={false} onPress={() => router.replace('/(auth)/login')} />
      </AuthScreen>
    );
  }

  const usernameHint =
    usernameStatus === 'short' ? `At least ${USERNAME_MIN_LENGTH} characters`
      : usernameStatus === 'invalid' ? usernameProblem(username.trim().toLowerCase())
      : usernameStatus === 'available' ? 'Nice, that one is free'
        : usernameStatus === 'taken' ? 'That username is taken'
          : null;

  return (
    <AuthScreen title="Create your account" subtitle="Find photo spots and the people who shoot them.">
      <TextField
        label="Full name"
        placeholder="Your name"
        value={fullName}
        onChangeText={(v) => { setFullName(v); clear('name'); }}
        maxLength={80}
        error={errors.name}
        autoCapitalize="words"
        autoComplete="name"
        textContentType="name"
        returnKeyType="next"
        onSubmitEditing={() => usernameRef.current?.focus()}
        submitBehavior="submit"
      />
      <TextField
        ref={usernameRef}
        label="Username"
        prefix="@"
        placeholder="yourname"
        value={username}
        onChangeText={(v) => { setUsername(v); clear('username'); }}
        maxLength={USERNAME_MAX_LENGTH}
        error={errors.username ?? (usernameStatus === 'taken' ? usernameHint : null)}
        hint={usernameStatus === 'taken' ? null : usernameHint}
        hintTone={usernameStatus === 'available' ? 'success' : 'muted'}
        autoCapitalize="none"
        autoCorrect={false}
        autoComplete="username-new"
        textContentType="username"
        returnKeyType="next"
        onSubmitEditing={() => emailRef.current?.focus()}
        submitBehavior="submit"
        right={
          usernameStatus === 'checking' ? <ActivityIndicator size="small" color={theme.color.muted} />
            : usernameStatus === 'available' ? <Ionicons name="checkmark-circle" size={20} color={theme.color.success} accessibilityLabel="Username available" />
              : null
        }
      />
      <TextField
        ref={emailRef}
        label="Email"
        placeholder="you@example.com"
        value={email}
        onChangeText={(v) => { setEmail(v); clear('email'); }}
        error={errors.email}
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
        placeholder={`At least ${PASSWORD_MIN_LENGTH} characters`}
        value={password}
        onChangeText={(v) => { setPassword(v); clear('password'); }}
        error={errors.password}
        secure
        autoComplete="new-password"
        textContentType="newPassword"
        returnKeyType="go"
        onSubmitEditing={handleSignUp}
      />

      <Button label="Create account" onPress={handleSignUp} loading={loading} style={styles.submit} />

      <Text style={styles.footer}>
        Already have an account?{' '}
        <Link href="/(auth)/login" style={styles.link}>Log in</Link>
      </Text>
    </AuthScreen>
  );
}

const styles = StyleSheet.create({
  submit: { marginTop: theme.space[6] },
  footer: { fontFamily: theme.font.bodyRegular, fontSize: theme.type.small, color: theme.color.muted, textAlign: 'center', marginTop: theme.space[6] },
  link: { fontFamily: theme.font.body, color: theme.color.gold },
  sentCard: {
    alignItems: 'center', gap: theme.space[3], marginTop: theme.space[4], padding: theme.space[5],
    borderRadius: theme.radius.md, backgroundColor: theme.color.surface, borderWidth: 1, borderColor: theme.color.surface2,
  },
  sentText: { fontFamily: theme.font.bodyRegular, fontSize: theme.type.body, lineHeight: 22, color: theme.color.cream, textAlign: 'center' },
  sentEmail: { fontFamily: theme.font.body, color: theme.color.gold },
});
