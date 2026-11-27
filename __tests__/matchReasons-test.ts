// Connect cards' "why you match" lines.
import { describe, it, expect } from '@jest/globals';
import { matchReasons, shared, tripOverlap } from '@/lib/matchReasons';

const me = {
  photography_genres: ['Astro', 'Landscape', 'Street'],
  place_interests: ['Mountains', 'Beaches'],
  home_city: 'Guwahati',
  trip_destinations: ['goa'],
  trip_start_date: '2026-03-10',
  trip_end_date: '2026-03-18',
};

describe('shared', () => {
  it('is case-insensitive, keeps their casing and order, and drops duplicates', () => {
    expect(shared(['astro', 'street'], ['Street', 'Astro', 'ASTRO', 'Portrait'])).toEqual(['Street', 'Astro']);
    expect(shared(null, ['A'])).toEqual([]);
  });
});

describe('tripOverlap', () => {
  it('returns shared places and the overlapping days', () => {
    const o = tripOverlap(me, { trip_destinations: ['goa', 'mumbai'], trip_start_date: '2026-03-15', trip_end_date: '2026-03-25' })!;
    expect(o.places).toEqual(['goa']);
    expect([o.start.getDate(), o.end.getDate()]).toEqual([15, 18]);
  });
  it('is null when dates do not overlap or no place is shared', () => {
    expect(tripOverlap(me, { trip_destinations: ['goa'], trip_start_date: '2026-03-19', trip_end_date: '2026-03-20' })).toBeNull();
    expect(tripOverlap(me, { trip_destinations: ['delhi'], trip_start_date: '2026-03-10', trip_end_date: '2026-03-18' })).toBeNull();
    expect(tripOverlap(me, { trip_destinations: ['goa'] })).toBeNull();
  });
});

describe('matchReasons', () => {
  it('orders trip first, then genres, and caps at max', () => {
    const them = { photography_genres: ['Landscape', 'Astro'], home_city: 'guwahati', trip_destinations: ['goa'], trip_start_date: '2026-03-12', trip_end_date: '2026-03-14' };
    expect(matchReasons(me, them).map((r) => r.text)).toEqual(['Both in Goa · 12–14 Mar', 'Both shoot Landscape & Astro']);
    expect(matchReasons(me, them, 3)[2].text).toBe('Also from guwahati');
  });
  it('summarises long genre lists', () => {
    const r = matchReasons({ photography_genres: ['A', 'B', 'C', 'D'] }, { photography_genres: ['A', 'B', 'C', 'D'] });
    expect(r[0].text).toBe('Both shoot A, B & 2 more');
  });
  it('mentions shared place interests in lower case', () => {
    expect(matchReasons(me, { place_interests: ['Beaches'] })[0].text).toBe('Both love beaches');
  });
  it('is empty with no viewer profile or nothing in common', () => {
    expect(matchReasons(null, { photography_genres: ['Astro'] })).toEqual([]);
    expect(matchReasons(me, { photography_genres: ['Portrait'] })).toEqual([]);
  });
});
