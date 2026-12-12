/**
 * Turns a Supabase / network / auth error into a sentence a user can act on.
 *
 * **Why**: raw messages like "new row violates row-level security policy" or
 * "AuthApiError: Invalid login credentials" were reaching Alerts directly
 * (.claude/rules/ui-ux.md: "Never a raw Supabase message").
 *
 * **Pass-through**: Postgres `raise exception` errors (code P0001) are
 * messages this project wrote in its own SQL, e.g. "A group needs at least
 * one admin", so they are shown as-is. Anything unrecognised gets the
 * caller's fallback, which should name what failed.
 */
type ErrorLike = { message?: unknown; code?: unknown; status?: unknown; name?: unknown } | null | undefined;

const RULES: { test: (msg: string, e: NonNullable<ErrorLike>) => boolean; text: string }[] = [
  {
    test: (m) => /network request failed|failed to fetch|fetch failed|network error|timed? ?out|ENOTFOUND|ECONNREFUSED/i.test(m),
    text: "You're offline or the connection dropped. Check it and try again.",
  },
  { test: (m) => /invalid login credentials/i.test(m), text: "That email and password don't match. Try again, or reset your password." },
  { test: (m) => /email not confirmed/i.test(m), text: 'Confirm your email first. The link is in your inbox.' },
  { test: (m) => /user already registered|already been registered/i.test(m), text: 'An account with this email already exists. Try logging in instead.' },
  { test: (m) => /password should be at least|weak password/i.test(m), text: 'That password is too weak. Use at least 8 characters, mixing letters and numbers.' },
  { test: (m, e) => e.code === 'otp_expired' || /token has expired or is invalid/i.test(m), text: 'That code is wrong or has expired. Check it, or ask for a new one.' },
  { test: (m) => /new password should be different/i.test(m), text: 'Pick a password you haven’t used here before.' },
  { test: (m) => /unable to validate email|invalid email/i.test(m), text: "That email address doesn't look right." },
  { test: (m, e) => e.status === 429 || /rate limit|too many requests/i.test(m), text: 'Too many tries in a row. Wait a minute, then try again.' },
  { test: (m) => /jwt expired|invalid jwt|refresh token/i.test(m), text: 'Your session expired. Sign in again to continue.' },
  { test: (m, e) => e.code === '42501' || /row-level security|permission denied/i.test(m), text: "You don't have permission to do that." },
  { test: (m, e) => e.code === '23505' || /duplicate key/i.test(m), text: 'That already exists.' },
];

/**
 * @param error anything a Supabase call or a fetch can reject with.
 * @param fallback what to show when the error isn't recognised; name the action, e.g. "Couldn't save your profile. Try again."
 */
export function friendlyError(error: unknown, fallback = 'Something went wrong. Try again.'): string {
  if (!error || typeof error !== 'object') return fallback;
  const e = error as NonNullable<ErrorLike>;
  const message = typeof e.message === 'string' ? e.message : '';
  if (e.code === 'P0001' && message) return message;
  const rule = RULES.find((r) => r.test(message, e));
  return rule ? rule.text : fallback;
}
