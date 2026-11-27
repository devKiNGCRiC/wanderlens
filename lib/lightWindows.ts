/**
 * lib/lightWindows.ts: a day's four "good light" windows as real start/end
 * instants, and which one is next.
 *
 * lib/goldenHour.ts answers "how many minutes until the next window" for the
 * Feed's one-line label. The Spot detail "Light at this spot" card and the
 * trail planner need more: actual clock times for each window, so they can
 * say "Golden hour 5:12 – 6:12 PM" and plan a start time around it.
 *
 * Same definitions as goldenHour.ts:
 * - Blue hour: civil twilight begin → sunrise, and sunset → civil twilight end.
 * - Golden hour: the 60 minutes after sunrise and the 60 minutes before sunset.
 */
import type { SunTimes } from '@/lib/sunTimes';

export type LightKind = 'golden' | 'blue';
export type LightWindow = { kind: LightKind; part: 'morning' | 'evening'; start: Date; end: Date };

const GOLDEN_MS = 60 * 60000;

/** The day's four windows in time order: morning blue, morning golden, evening golden, evening blue. */
export function dayWindows(t: SunTimes): LightWindow[] {
  return [
    { kind: 'blue', part: 'morning', start: t.civilTwilightBegin, end: t.sunrise },
    { kind: 'golden', part: 'morning', start: t.sunrise, end: new Date(t.sunrise.getTime() + GOLDEN_MS) },
    { kind: 'golden', part: 'evening', start: new Date(t.sunset.getTime() - GOLDEN_MS), end: t.sunset },
    { kind: 'blue', part: 'evening', start: t.sunset, end: t.civilTwilightEnd },
  ];
}

/**
 * The window that is happening now, or the next one to start.
 * Looks at today first; once today's last window has ended, tomorrow's first.
 * Returns null only when there's no `tomorrow` to fall back on.
 */
export function nextWindow(now: Date, today: SunTimes, tomorrow: SunTimes | null): (LightWindow & { active: boolean }) | null {
  const t = now.getTime();
  for (const w of dayWindows(today)) {
    if (t < w.end.getTime()) return { ...w, active: t >= w.start.getTime() };
  }
  if (!tomorrow) return null;
  return { ...dayWindows(tomorrow)[0], active: false };
}

/** The next window of one kind (e.g. the next golden hour), with the same today → tomorrow rule. */
export function nextWindowOfKind(now: Date, kind: LightKind, today: SunTimes, tomorrow: SunTimes | null): (LightWindow & { active: boolean }) | null {
  const t = now.getTime();
  const candidates = [...dayWindows(today), ...(tomorrow ? dayWindows(tomorrow) : [])].filter((w) => w.kind === kind);
  const w = candidates.find((c) => t < c.end.getTime());
  return w ? { ...w, active: t >= w.start.getTime() } : null;
}

/** "in 2h 10m", "in 12m", "now"; for a countdown to `target`. */
export function formatCountdown(now: Date, target: Date): string {
  const mins = Math.max(0, Math.round((target.getTime() - now.getTime()) / 60000));
  if (mins <= 0) return 'now';
  if (mins < 60) return `in ${mins}m`;
  const h = Math.floor(mins / 60);
  const m = mins % 60;
  return `in ${h}h${m ? ` ${m}m` : ''}`;
}

/** Short local clock time, e.g. "5:42 PM" (or "17:42" where the device uses 24-hour time). */
export function formatClock(d: Date): string {
  return d.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
}

/**
 * Where `now` falls between the day's first light (civil twilight begin) and
 * last light (civil twilight end), from 0 to 1, clamped. Drives the "now"
 * marker on the light card's day strip.
 */
export function dayProgress(now: Date, t: SunTimes): number {
  const start = t.civilTwilightBegin.getTime();
  const span = t.civilTwilightEnd.getTime() - start;
  if (span <= 0) return 0;
  return Math.min(1, Math.max(0, (now.getTime() - start) / span));
}
