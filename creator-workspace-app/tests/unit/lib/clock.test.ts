import { describe, expect, it } from 'vitest';
import { isValidIsoTimestamp, systemClock } from '@/lib/clock';

describe('systemClock', () => {
  it('returns a valid ISO 8601 UTC timestamp', () => {
    expect(isValidIsoTimestamp(systemClock.now())).toBe(true);
  });
});

describe('isValidIsoTimestamp', () => {
  it('accepts a real toISOString() output', () => {
    expect(isValidIsoTimestamp(new Date('2026-01-01T00:00:00.000Z').toISOString())).toBe(true);
  });

  it('rejects a loosely-parseable but non-ISO string', () => {
    expect(isValidIsoTimestamp('January 1, 2026')).toBe(false);
  });

  it('rejects an empty string', () => {
    expect(isValidIsoTimestamp('')).toBe(false);
  });

  it('rejects a date-only string (missing time component)', () => {
    expect(isValidIsoTimestamp('2026-01-01')).toBe(false);
  });

  it('rejects garbage', () => {
    expect(isValidIsoTimestamp('not-a-date')).toBe(false);
  });
});
