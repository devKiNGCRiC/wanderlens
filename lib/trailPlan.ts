/**
 * lib/trailPlan.ts: turns an AI trail's ordered stops into a walkable plan:
 * leg distances, total distance, a walking-time estimate, and a suggested
 * start time that lands the trail in golden hour.
 *
 * **Honesty note**: distances are straight lines between stops (no routing
 * service; the app is free-tier only). Walking time therefore applies a
 * detour factor to the straight line, and the UI labels both as estimates.
 */
import { haversineMeters } from '@/lib/clusterSpots';
import { formatClock, nextWindowOfKind } from '@/lib/lightWindows';
import type { SunTimes } from '@/lib/sunTimes';

export type LatLng = { lat: number; lng: number };

/** Average walking pace, km/h. */
const WALK_KMH = 4.5;
/** Real paths are longer than a straight line; 1.3 is a common urban/trail rule of thumb. */
const DETOUR = 1.3;
/** Time spent shooting at each stop, minutes. */
export const DWELL_MIN = 15;

/** Straight-line metres of each leg: from[0]→pts[0], pts[0]→pts[1], … `from` is optional (e.g. the user's position). */
export function legMeters(points: LatLng[], from?: LatLng | null): number[] {
  const all = from ? [from, ...points] : points;
  const legs: number[] = [];
  for (let i = 1; i < all.length; i++) legs.push(haversineMeters(all[i - 1].lat, all[i - 1].lng, all[i].lat, all[i].lng));
  return legs;
}

/** Walking minutes for a straight-line distance, with the detour factor applied. */
export function walkingMinutes(meters: number): number {
  return Math.round(((meters * DETOUR) / 1000 / WALK_KMH) * 60);
}

/** Total time for the outing: walking every leg plus DWELL_MIN at each stop. */
export function outingMinutes(points: LatLng[], from?: LatLng | null): number {
  const walk = legMeters(points, from).reduce((sum, m) => sum + walkingMinutes(m), 0);
  return walk + points.length * DWELL_MIN;
}

/** "850 m", "6.4 km", "24 km". */
export function formatDistance(meters: number): string {
  if (meters < 1000) return `${Math.round(meters / 10) * 10} m`;
  const km = meters / 1000;
  return `${km < 10 ? km.toFixed(1) : Math.round(km)} km`;
}

/** "45 min", "1 h 20 min", "3 h". */
export function formatDuration(minutes: number): string {
  if (minutes < 60) return `${minutes} min`;
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  return m ? `${h} h ${m} min` : `${h} h`;
}

export type StartSuggestion =
  | { kind: 'leave-at'; text: string; leaveAt: Date }
  | { kind: 'leave-now'; text: string }
  | { kind: 'in-progress'; text: string };

/**
 * When to set off so the last stop is reached as golden hour begins, i.e.
 * the outing ends inside the best light. Uses the next golden window that
 * hasn't ended (today's evening one, or tomorrow morning's).
 *
 * The plan keeps the final stop for the light: start = goldenStart − (outing − last dwell).
 */
export function suggestStart(now: Date, totalMinutes: number, today: SunTimes, tomorrow: SunTimes | null): StartSuggestion | null {
  const golden = nextWindowOfKind(now, 'golden', today, tomorrow);
  if (!golden) return null;
  if (golden.active) {
    return { kind: 'in-progress', text: `Golden hour is on now, until ${formatClock(golden.end)}. Start with the closest stop.` };
  }
  const leadMs = (totalMinutes - DWELL_MIN) * 60000;
  const leaveAt = new Date(golden.start.getTime() - leadMs);
  if (leaveAt.getTime() <= now.getTime()) {
    return { kind: 'leave-now', text: `Leave now to reach the last stop as golden hour starts at ${formatClock(golden.start)}.` };
  }
  const day = golden.start.getDate() === now.getDate() ? '' : ' tomorrow';
  return {
    kind: 'leave-at',
    leaveAt,
    text: `Start by ${formatClock(leaveAt)}${day} to reach the last stop as golden hour begins (${formatClock(golden.start)}).`,
  };
}
