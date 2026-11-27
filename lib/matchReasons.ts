/**
 * lib/matchReasons.ts: why two travelers might want to meet, in plain words.
 *
 * The Connect tab used to list people with no reason attached, which made it
 * read like a directory. These short reasons ("Both in Goa · 12–18 Mar",
 * "Both shoot Astro & Landscape", "Also from Guwahati") put the app's thesis
 * on the card: you meet people by shared destination, dates and genre.
 *
 * Pure functions over profile fields; every input may be null.
 */
import { fromDateOnly } from '@/lib/dateOnly';
import { formatDateRange, placeList } from '@/lib/tripStatus';

export type MatchProfile = {
  photography_genres?: string[] | null;
  place_interests?: string[] | null;
  home_city?: string | null;
  trip_destinations?: string[] | null;
  trip_start_date?: string | null;
  trip_end_date?: string | null;
};

export type MatchReason = { kind: 'trip' | 'genre' | 'city' | 'place'; text: string };

const norm = (s: string) => s.trim().toLowerCase();

/** Items present in both lists (case-insensitive), in `theirs` order and casing. */
export function shared(mine: string[] | null | undefined, theirs: string[] | null | undefined): string[] {
  if (!mine?.length || !theirs?.length) return [];
  const set = new Set(mine.map(norm));
  const seen = new Set<string>();
  return theirs.filter((t) => {
    const k = norm(t);
    if (!set.has(k) || seen.has(k)) return false;
    seen.add(k);
    return true;
  });
}

/** "A", "A & B", "A, B & 2 more". */
function joinShort(items: string[]): string {
  if (items.length <= 2) return items.join(' & ');
  return `${items[0]}, ${items[1]} & ${items.length - 2} more`;
}

/**
 * Overlap of two trips: the shared destinations and the days both are there.
 * Null when either trip is incomplete, no destination is shared, or the
 * dates don't overlap.
 */
export function tripOverlap(me: MatchProfile, them: MatchProfile): { places: string[]; start: Date; end: Date } | null {
  if (!me.trip_start_date || !me.trip_end_date || !them.trip_start_date || !them.trip_end_date) return null;
  const places = shared(me.trip_destinations, them.trip_destinations);
  if (places.length === 0) return null;
  const start = new Date(Math.max(fromDateOnly(me.trip_start_date).getTime(), fromDateOnly(them.trip_start_date).getTime()));
  const end = new Date(Math.min(fromDateOnly(me.trip_end_date).getTime(), fromDateOnly(them.trip_end_date).getTime()));
  if (start.getTime() > end.getTime()) return null;
  return { places, start, end };
}

/**
 * Up to `max` reasons, strongest first: overlapping trip, shared genres, same
 * home city, shared kinds of place.
 */
export function matchReasons(me: MatchProfile | null | undefined, them: MatchProfile, max = 2): MatchReason[] {
  if (!me) return [];
  const out: MatchReason[] = [];
  const trip = tripOverlap(me, them);
  if (trip) out.push({ kind: 'trip', text: `Both in ${placeList(trip.places)} · ${formatDateRange(trip.start, trip.end)}` });
  const genres = shared(me.photography_genres, them.photography_genres);
  if (genres.length) out.push({ kind: 'genre', text: `Both shoot ${joinShort(genres)}` });
  if (me.home_city && them.home_city && norm(me.home_city) === norm(them.home_city)) {
    out.push({ kind: 'city', text: `Also from ${them.home_city.trim()}` });
  }
  const places = shared(me.place_interests, them.place_interests);
  if (places.length) out.push({ kind: 'place', text: `Both love ${joinShort(places).toLowerCase()}` });
  return out.slice(0, max);
}
