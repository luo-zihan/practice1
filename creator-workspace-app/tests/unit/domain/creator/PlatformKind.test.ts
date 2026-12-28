import { describe, expect, it } from 'vitest';
import { DomainValidationError } from '@/domain/errors';
import { isPlatformKind, PLATFORM_KINDS, toPlatformKind } from '@/domain/creator/PlatformKind';

describe('PlatformKind', () => {
  it('has one distinct literal per platform (no coarse grouping)', () => {
    expect(PLATFORM_KINDS).toEqual([
      'XIAOHONGSHU',
      'TIKTOK',
      'DOUYIN',
      'INSTAGRAM',
      'YOUTUBE',
      'THREADS',
      'CUSTOM',
    ]);
  });

  it('TIKTOK and DOUYIN are kept as separate values, not merged into one "short video" kind', () => {
    expect(PLATFORM_KINDS).toContain('TIKTOK');
    expect(PLATFORM_KINDS).toContain('DOUYIN');
  });

  it('isPlatformKind accepts every known value', () => {
    for (const kind of PLATFORM_KINDS) {
      expect(isPlatformKind(kind)).toBe(true);
    }
  });

  it('isPlatformKind rejects an unknown string', () => {
    expect(isPlatformKind('FACEBOOK')).toBe(false);
    expect(isPlatformKind('')).toBe(false);
  });

  it('toPlatformKind returns the value when valid', () => {
    expect(toPlatformKind('CUSTOM')).toBe('CUSTOM');
  });

  it('toPlatformKind throws INVALID_PLATFORM_KIND for an unrecognized string — a plain SQLite-persisted string must not silently rehydrate into a bogus platform', () => {
    expect(() => toPlatformKind('facebook')).toThrow(DomainValidationError);
    try {
      toPlatformKind('facebook');
    } catch (error) {
      expect((error as DomainValidationError).code).toBe('INVALID_PLATFORM_KIND');
    }
  });
});
