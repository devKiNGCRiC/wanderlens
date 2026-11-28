// Chat thread day dividers.
import { describe, it, expect } from '@jest/globals';
import { dayLabel, dividerFor, sameDay } from '@/lib/chatDays';

// Wednesday 28 Oct 2026, 15:00 local.
const now = new Date(2026, 9, 28, 15, 0);
const at = (d: number, h = 10, m = 9, y = 2026) => new Date(y, m, d, h);

describe('dayLabel', () => {
  it('uses Today / Yesterday / weekday / date', () => {
    expect(dayLabel(at(28, 1), now)).toBe('Today');
    expect(dayLabel(at(27, 23), now)).toBe('Yesterday');
    expect(dayLabel(at(24), now)).toBe('Saturday');
    expect(dayLabel(at(21), now)).toBe('21 Oct');
    expect(dayLabel(at(12, 10, 2, 2025), now)).toBe('12 Mar 2025');
  });
});

describe('sameDay', () => {
  it('compares local calendar days', () => {
    expect(sameDay(at(28, 0), at(28, 23))).toBe(true);
    expect(sameDay(at(27, 23), at(28, 0))).toBe(false);
  });
});

describe('dividerFor (newest first)', () => {
  const rows = [at(28, 14), at(28, 9), at(27, 20), at(20, 8)].map((d) => ({ created_at: d.toISOString() }));
  it('shows a divider only where the day changes, and on the oldest loaded message', () => {
    expect(rows.map((_, i) => dividerFor(rows, i, now))).toEqual([null, 'Today', 'Yesterday', '20 Oct']);
  });
});
