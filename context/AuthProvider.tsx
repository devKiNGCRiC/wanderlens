/**
 * AuthProvider: the app-wide source of truth for "who is signed in".
 *
 * Purpose: holds the Supabase session, the signed-in user's `profiles` row,
 * and password-recovery state, and exposes them through `useAuth()`. It wraps
 * the whole app in app/_layout.tsx, whose `<Stack.Protected>` guards read
 * `session`, `profile.onboarded`, `loading`, and `recoveryEmail` to decide
 * which group of screens is reachable (recovery, signed out, onboarding, or
 * the main app). ChatProvider and NotificationsProvider sit inside it and read
 * `session` from here.
 *
 * How it works:
 * - Subscribes to `supabase.auth.onAuthStateChange`, which fires once on
 *   startup with the stored session (or null) and again on every sign-in,
 *   sign-out, and token refresh.
 * - On each event it loads the user's profile row from the `profiles` table
 *   and only then flips `loading` to false, so the guards never see a session
 *   without its profile.
 * - Holds `recoveryEmail` while a password reset is under way. Resets use a
 *   code typed into the app, never a link: any app or web page can open a
 *   `wanderlens://` link, and the old one could carry someone else's session.
 * - Screens call `refreshProfile()` after they change the profile (onboarding,
 *   edit-profile) so the guards and UI see the new values.
 *
 * Why only onAuthStateChange: a parallel `getSession()` call raced with the
 * listener in an earlier version (see the commented-out block below and
 * .claude/rules/supabase.md). This file must stay the only place that reads
 * session state from `supabase.auth`.
 */
//AuthProvider.tsx
import { createContext, useContext, useEffect, useState, useCallback, type PropsWithChildren } from 'react';
import type { Session } from '@supabase/supabase-js';
import { supabase } from '@/lib/supabase';

/**
 * One row of the `profiles` table (loaded with `select('*')`). The row is
 * auto-created by the `handle_new_user` trigger on signup, and filled in by
 * onboarding. `onboarded` decides which auth guard the user lands in.
 */
type Profile = {
  id: string;
  full_name: string | null;
  username: string | null;
  bio: string | null;
  avatar_url: string | null;
  banner_url: string | null;
  user_type: string | null;
  photography_genres: string[] | null;
  place_interests: string[] | null;
  travel_style: string | null;
  home_city: string | null;
  country: string | null;
  onboarded: boolean;
  trip_destinations: string[] | null;
  trip_start_date: string | null;
  trip_end_date: string | null;
};

/** Everything `useAuth()` returns. */
type AuthContextType = {
  session: Session | null;
  profile: Profile | null;
  // True until the first auth event (and its profile fetch) has finished.
  loading: boolean;
  // Re-reads the profile row after a screen has updated it.
  refreshProfile: () => Promise<void>;
  signOut: () => Promise<void>;
  // The address being reset, non-null exactly while the user is mid
  // password-reset. Deliberately independent of `session` (see the guard in
  // app/_layout.tsx): the emailed code signs the user in, which would otherwise
  // look like a normal login and skip the step that sets a new password.
  recoveryEmail: string | null;
  // Opens reset-password.tsx for this address (called by forgot-password.tsx).
  startPasswordRecovery: (email: string) => void;
  // Clears `recoveryEmail` once reset-password.tsx is done, releasing the recovery guard.
  completePasswordRecovery: () => void;
};

// Default values are only used if a component calls useAuth() outside the
// provider; `loading: true` keeps such a component in its loading state.
const AuthContext = createContext<AuthContextType>({
  session: null,
  profile: null,
  loading: true,
  refreshProfile: async () => {},
  signOut: async () => {},
  recoveryEmail: null,
  startPasswordRecovery: () => {},
  completePasswordRecovery: () => {},
});

/**
 * Hook for reading auth state anywhere in the app.
 * @returns The session, profile, loading flag, recovery state, and auth actions.
 */
export function useAuth() {
  return useContext(AuthContext);
}

/**
 * Provider component rendered once at the root in app/_layout.tsx.
 * Owns the session/profile state and the auth subscription.
 */
export function AuthProvider({ children }: PropsWithChildren) {
  // Auth state shared with the whole app through the context value below.
  const [session, setSession] = useState<Session | null>(null);
  const [profile, setProfile] = useState<Profile | null>(null);
  const [loading, setLoading] = useState(true);
  const [recoveryEmail, setRecoveryEmail] = useState<string | null>(null);

  // Loads the signed-in user's profile row. On a request error the previous
  // profile value is left as it was.
  // If the row is MISSING (the signup trigger failed, or it was deleted by
  // hand), the account would otherwise be stuck on onboarding forever:
  // onboarding saves with an UPDATE, which matches nothing. So the server
  // recreates it once from the signup details (ensure_my_profile, which only
  // ever acts on the caller) and the row is read again.
  // Wrapped in useCallback so its identity is stable for the effects below.
  const fetchProfile = useCallback(async (userId: string) => {
    const read = () => supabase.from('profiles').select('*').eq('id', userId).maybeSingle();
    const { data, error } = await read();
    if (error) return;
    if (data) { setProfile(data); return; }
    const { data: repaired, error: repairError } = await supabase.rpc('ensure_my_profile');
    if (repairError || !repaired) { setProfile(null); return; }
    const retry = await read();
    if (!retry.error) setProfile(retry.data);
  }, []);

  // Kept on purpose: this is the earlier version that called getSession() AND
  // subscribed to onAuthStateChange. The two raced each other (both set the
  // session and fetched the profile). It stays here as a reminder not to
  // re-add a parallel getSession() call; see .claude/rules/supabase.md.
  // useEffect(() => {
  //   supabase.auth.getSession().then(async ({ data: { session } }) => {
  //     setSession(session);
  //     if (session?.user) await fetchProfile(session.user.id);
  //     setLoading(false);
  //   });

  //   const { data: listener } = supabase.auth.onAuthStateChange(async (_event, session) => {
  //     setSession(session);
  //     if (session?.user) await fetchProfile(session.user.id);
  //     else setProfile(null);
  //   });

  //   return () => listener.subscription.unsubscribe();
  // }, [fetchProfile]);

  // The single auth subscription. onAuthStateChange also fires an initial
  // event with the session restored from AsyncStorage, so no separate
  // getSession() is needed. `loading` is cleared only after the profile fetch,
  // so app/_layout.tsx's guards decide on complete data.
  useEffect(() => {
    // Prevents state updates after the provider unmounts.
    let mounted = true;

    const { data: listener } = supabase.auth.onAuthStateChange(async (_event, session) => {
      if (!mounted) return;
      setSession(session);
      // Signed in: load the profile. Signed out: clear the stale profile.
      if (session?.user) {
        await fetchProfile(session.user.id);
      } else {
        setProfile(null);
      }
      setLoading(false);
    });

    // Cleanup: stop listening when the provider unmounts.
    return () => {
      mounted = false;
      listener.subscription.unsubscribe();
    };
  }, [fetchProfile]);

  // Called by onboarding.tsx and edit-profile.tsx after they write to `profiles`.
  const refreshProfile = useCallback(async () => {
    if (session?.user) await fetchProfile(session.user.id);
  }, [session, fetchProfile]);

  // Signing out triggers onAuthStateChange above, which clears session and profile.
  const signOut = useCallback(async () => {
    await supabase.auth.signOut();
  }, []);

  // Ends recovery mode; the normal session-based guards take over again.
  const completePasswordRecovery = useCallback(() => {
    setRecoveryEmail(null);
  }, []);

  // Expose state and actions to every descendant via useAuth().
  return (
    <AuthContext.Provider value={{ session, profile, loading, refreshProfile, signOut, recoveryEmail, startPasswordRecovery: setRecoveryEmail, completePasswordRecovery }}>
      {children}
    </AuthContext.Provider>
  );
}