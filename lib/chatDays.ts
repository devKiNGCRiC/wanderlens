/**
 * lib/chatDays.ts: day dividers for a chat thread ("Today", "Yesterday",
 * "Tuesday", "12 Mar", "12 Mar 2025").
 *
 * The thread list is inverted (newest first), so a message starts a new day
 * when the message after it in the array (the older neighbour) is from a
 * different local calendar day, or when it's the oldest one loaded.
 */
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const WEEKDAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];

function startOfDay(d: Date): number {
  return new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
}

/** True when two instants fall on the same local calendar day. */
export function sameDay(a: Date, b: Date): boolean {
  return startOfDay(a) === startOfDay(b);
}

/** Divider text for a day, relative to `now`. */
export function dayLabel(d: Date, now: Date = new Date()): string {
  const days = Math.round((startOfDay(now) - startOfDay(d)) / 86400000);
  if (days === 0) return 'Today';
  if (days === 1) return 'Yesterday';
  if (days > 1 && days < 7) return WEEKDAYS[d.getDay()];
  const base = `${d.getDate()} ${MONTHS[d.getMonth()]}`;
  return d.getFullYear() === now.getFullYear() ? base : `${base} ${d.getFullYear()}`;
}

/**
 * For a newest-first list: the divider label to show above item `index`, or
 * null when it's the same day as the older message below it in the array.
 */
export function dividerFor<T extends { created_at: string }>(items: T[], index: number, now: Date = new Date()): string | null {
  const current = new Date(items[index].created_at);
  const older = items[index + 1];
  if (older && sameDay(new Date(older.created_at), current)) return null;
  return dayLabel(current, now);
}
