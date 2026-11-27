// Spot detail's "Light at this spot" card: the day's windows and what's next.
import { describe, it, expect } from '@jest/globals';
import { dayWindows, nextWindow, nextWindowOfKind, formatCountdown, dayProgress } from '@/lib/lightWindows';
import type { SunTimes } from '@/lib/sunTimes';

// Twilight 05:30, sunrise 06:00, sunset 18:00, twilight ends 18:30.
const at = (h: number, m = 0, d = 9) => new Date(2026, 9, d, h, m);
const day = (d: number): SunTimes => ({
  civilTwilightBegin: at(5, 30, d),
  sunrise: at(6, 0, d),
  sunset: at(18, 0, d),
  civilTwilightEnd: at(18, 30, d),
});
const today = day(9);
const tomorrow = day(10);

describe('dayWindows', () => {
  it('returns the four windows in order with golden hour bracketing sunrise and sunset', () => {
    const w = dayWindows(today);
    expect(w.map((x) => `${x.part} ${x.kind}`)).toEqual(['morning blue', 'morning golden', 'evening golden', 'evening blue']);
    expect(w[1].end).toEqual(at(7, 0));
    expect(w[2].start).toEqual(at(17, 0));
  });
});

describe('nextWindow', () => {
  it('midday: the evening golden hour is next, not active', () => {
    const w = nextWindow(at(12), today, tomorrow)!;
    expect([w.kind, w.part, w.active]).toEqual(['golden', 'evening', false]);
  });
  it('during evening golden hour it is active', () => {
    expect(nextWindow(at(17, 30), today, tomorrow)!.active).toBe(true);
  });
  it('after last light it rolls to tomorrow morning blue hour', () => {
    const w = nextWindow(at(21), today, tomorrow)!;
    expect([w.kind, w.part, w.start]).toEqual(['blue', 'morning', at(5, 30, 10)]);
  });
  it('after last light with no tomorrow data it returns null', () => {
    expect(nextWindow(at(21), today, null)).toBeNull();
  });
});

describe('nextWindowOfKind', () => {
  it('finds the next golden hour from mid-morning (the evening one)', () => {
    expect(nextWindowOfKind(at(9), 'golden', today, tomorrow)!.start).toEqual(at(17, 0));
  });
  it('rolls golden hour to tomorrow once tonight is over', () => {
    expect(nextWindowOfKind(at(18, 10), 'golden', today, tomorrow)!.start).toEqual(at(6, 0, 10));
  });
});

describe('formatCountdown', () => {
  it('formats minutes and hours', () => {
    expect(formatCountdown(at(12), at(12, 40))).toBe('in 40m');
    expect(formatCountdown(at(12), at(14, 10))).toBe('in 2h 10m');
    expect(formatCountdown(at(12), at(15))).toBe('in 3h');
    expect(formatCountdown(at(12), at(11))).toBe('now');
  });
});

describe('dayProgress', () => {
  it('is 0 at first light, 1 at last light, and clamps outside', () => {
    expect(dayProgress(at(5, 30), today)).toBe(0);
    expect(dayProgress(at(18, 30), today)).toBe(1);
    expect(dayProgress(at(3), today)).toBe(0);
    expect(dayProgress(at(22), today)).toBe(1);
    expect(dayProgress(at(12), today)).toBeCloseTo(0.5, 5);
  });
});
