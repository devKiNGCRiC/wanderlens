// The AI trail's walking plan: distances, time estimate, and golden-hour start.
import { describe, it, expect } from '@jest/globals';
import { legMeters, walkingMinutes, outingMinutes, formatDistance, formatDuration, suggestStart, DWELL_MIN } from '@/lib/trailPlan';
import type { SunTimes } from '@/lib/sunTimes';

const at = (h: number, m = 0, d = 9) => new Date(2026, 9, d, h, m);
const day = (d: number): SunTimes => ({
  civilTwilightBegin: at(5, 30, d),
  sunrise: at(6, 0, d),
  sunset: at(18, 0, d),
  civilTwilightEnd: at(18, 30, d),
});

// Roughly 1.11 km per 0.01° of latitude.
const A = { lat: 26.0, lng: 91.0 };
const B = { lat: 26.01, lng: 91.0 };
const C = { lat: 26.02, lng: 91.0 };

describe('legMeters', () => {
  it('measures each leg, optionally from a starting point', () => {
    const legs = legMeters([B, C], A);
    expect(legs).toHaveLength(2);
    expect(legs[0]).toBeGreaterThan(1100);
    expect(legs[0]).toBeLessThan(1125);
    expect(legMeters([A, B, C])).toHaveLength(2);
    expect(legMeters([A])).toEqual([]);
  });
});

describe('walkingMinutes / outingMinutes', () => {
  it('applies the detour factor at 4.5 km/h', () => {
    // 4.5 km straight → 5.85 km walked → 78 minutes.
    expect(walkingMinutes(4500)).toBe(78);
  });
  it('adds dwell time at every stop', () => {
    expect(outingMinutes([A])).toBe(DWELL_MIN);
    expect(outingMinutes([A, B])).toBe(walkingMinutes(legMeters([A, B])[0]) + 2 * DWELL_MIN);
  });
});

describe('formatters', () => {
  it('formats distance', () => {
    expect(formatDistance(847)).toBe('850 m');
    expect(formatDistance(6420)).toBe('6.4 km');
    expect(formatDistance(23700)).toBe('24 km');
  });
  it('formats duration', () => {
    expect(formatDuration(45)).toBe('45 min');
    expect(formatDuration(80)).toBe('1 h 20 min');
    expect(formatDuration(180)).toBe('3 h');
  });
});

describe('suggestStart', () => {
  const today = day(9);
  const tomorrow = day(10);
  it('midday: leave early enough that the last stop meets golden hour (17:00)', () => {
    // 75-minute outing, last stop's 15-minute dwell is inside the light → leave 60 minutes before 17:00.
    const s = suggestStart(at(12), 75, today, tomorrow)!;
    expect(s.kind).toBe('leave-at');
    if (s.kind === 'leave-at') expect(s.leaveAt).toEqual(at(16, 0));
  });
  it('says leave now when the start time has already passed', () => {
    expect(suggestStart(at(16, 30), 75, today, tomorrow)!.kind).toBe('leave-now');
  });
  it('during golden hour it says the light is on now', () => {
    expect(suggestStart(at(17, 20), 75, today, tomorrow)!.kind).toBe('in-progress');
  });
  it('after sunset it plans for tomorrow morning', () => {
    const s = suggestStart(at(20), 75, today, tomorrow)!;
    expect(s.kind).toBe('leave-at');
    if (s.kind === 'leave-at') {
      expect(s.leaveAt).toEqual(at(5, 0, 10));
      expect(s.text).toContain('tomorrow');
    }
  });
});
