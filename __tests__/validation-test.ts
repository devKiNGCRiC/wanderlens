// Form validation messages: name only what's missing.
import { describe, it, expect } from '@jest/globals';
import { missingNames, joinNames, stillNeeded, looksLikeEmail, usernameProblem } from '@/lib/validation';

describe('usernameProblem', () => {
  it('accepts normal usernames', () => {
    for (const name of ['kingcric', 'raj_roy.28', 'a-b-c-d', 'x'.repeat(30)]) expect(usernameProblem(name)).toBeNull();
  });
  it('rejects short, long, odd-character and reserved names', () => {
    // The last one uses a Cyrillic "а" to imitate a Latin one.
    for (const name of ['raj', 'x'.repeat(31), 'raj roy', 'admin', 'r\u0430jroy']) expect(usernameProblem(name)).not.toBeNull();
  });
});

describe('joinNames', () => {
  it('handles zero, one, two and many names', () => {
    expect(joinNames([])).toBe('');
    expect(joinNames(['a title'])).toBe('a title');
    expect(joinNames(['a title', 'a genre'])).toBe('a title and a genre');
    expect(joinNames(['a photo', 'a title', 'a genre'])).toBe('a photo, a title and a genre');
  });
});

describe('missingNames / stillNeeded', () => {
  const reqs = [
    { ok: true, name: 'a photo' },
    { ok: false, name: 'a title' },
    { ok: true, name: 'a location' },
    { ok: false, name: 'a genre' },
  ];
  it('lists only the unmet requirements, in form order', () => {
    expect(missingNames(reqs)).toEqual(['a title', 'a genre']);
  });
  it('builds a sentence naming just those', () => {
    expect(stillNeeded(reqs)).toBe('Still needed: a title and a genre.');
  });
  it('is empty when everything is filled', () => {
    expect(stillNeeded(reqs.map((r) => ({ ...r, ok: true })))).toBe('');
  });
});

describe('looksLikeEmail', () => {
  it('accepts ordinary addresses, trimming spaces', () => {
    expect(looksLikeEmail('a@b.co')).toBe(true);
    expect(looksLikeEmail('  first.last+tag@mail.example.org ')).toBe(true);
  });
  it('rejects missing parts, spaces and one-letter TLDs', () => {
    expect(looksLikeEmail('')).toBe(false);
    expect(looksLikeEmail('a@b')).toBe(false);
    expect(looksLikeEmail('a b@c.com')).toBe(false);
    expect(looksLikeEmail('@c.com')).toBe(false);
    expect(looksLikeEmail('a@b.c')).toBe(false);
  });
});
