import { describe, expect, it } from '@jest/globals';
import { friendlyError } from '@/lib/friendlyError';

describe('friendlyError', () => {
  it('returns the fallback for nothing or a non-object', () => {
    expect(friendlyError(null, 'fb')).toBe('fb');
    expect(friendlyError(undefined)).toBe('Something went wrong. Try again.');
    expect(friendlyError('boom', 'fb')).toBe('fb');
  });

  it('never leaks an unrecognised raw message', () => {
    expect(friendlyError({ message: 'column "x" does not exist', code: '42703' }, 'fb')).toBe('fb');
  });

  it('passes through messages raised by our own SQL (P0001)', () => {
    expect(friendlyError({ message: 'A group needs at least one admin', code: 'P0001' }, 'fb')).toBe('A group needs at least one admin');
  });

  it('maps network failures', () => {
    expect(friendlyError(new TypeError('Network request failed'))).toMatch(/offline/);
    expect(friendlyError({ message: 'TypeError: Failed to fetch' })).toMatch(/offline/);
  });

  it('maps common auth errors', () => {
    expect(friendlyError({ message: 'Invalid login credentials', status: 400 })).toMatch(/don't match/);
    expect(friendlyError({ message: 'Email not confirmed' })).toMatch(/Confirm your email/);
    expect(friendlyError({ message: 'User already registered' })).toMatch(/already exists/);
    expect(friendlyError({ message: 'anything', status: 429 })).toMatch(/Too many tries/);
  });

  it('maps RLS and unique violations', () => {
    expect(friendlyError({ message: 'new row violates row-level security policy for table "spots"', code: '42501' })).toMatch(/permission/);
    expect(friendlyError({ message: 'duplicate key value violates unique constraint', code: '23505' })).toBe('That already exists.');
  });
});
