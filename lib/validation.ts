/**
 * lib/validation.ts: "what's still missing" for forms.
 *
 * Used by Add Spot, onboarding and signup so a failed Save names only the
 * fields that are actually missing ("Still needed: a title and a genre.")
 * instead of listing every required field. Pure functions, no React.
 */

/** One required field: whether it's filled, and how to name it in a sentence ("a title"). */
export type Requirement = { ok: boolean; name: string };

/** Names of the requirements that aren't met, in form order. */
export function missingNames(requirements: Requirement[]): string[] {
  return requirements.filter((r) => !r.ok).map((r) => r.name);
}

/** "a", "a and b", "a, b and c". */
export function joinNames(names: string[]): string {
  if (names.length <= 1) return names[0] ?? '';
  return `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}`;
}

/** "Still needed: a title and a genre." — or '' when nothing is missing. */
export function stillNeeded(requirements: Requirement[]): string {
  const names = missingNames(requirements);
  return names.length === 0 ? '' : `Still needed: ${joinNames(names)}.`;
}

/** Names nobody can register, so no one can pose as the app or its staff. */
const RESERVED_USERNAMES = ['admin', 'administrator', 'moderator', 'official', 'root', 'staff', 'support', 'system', 'wanderlens'];

/** Shortest password accepted. Keep in step with Supabase: Authentication → Providers → Email. */
export const PASSWORD_MIN_LENGTH = 8;

/** Longest username allowed. */
export const USERNAME_MAX_LENGTH = 30;

/**
 * What's wrong with a username (already trimmed and lower-cased), or null.
 * Keep in step with is_valid_username() in
 * supabase/migrations/20260952000000_launch_hardening.sql, which enforces it.
 */
export function usernameProblem(username: string): string | null {
  if (username.length < 4) return 'Use at least 4 characters.';
  if (username.length > USERNAME_MAX_LENGTH) return `Use ${USERNAME_MAX_LENGTH} characters or fewer.`;
  if (!/^[a-z0-9._-]+$/.test(username)) return 'Use only letters, numbers, dots, dashes and underscores.';
  if (RESERVED_USERNAMES.includes(username)) return "That username isn't available.";
  return null;
}

/**
 * A light "does this look like an email" check for inline form feedback:
 * something@something.tld, no spaces. The server is the real authority.
 */
export function looksLikeEmail(value: string): boolean {
  return /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(value.trim());
}
