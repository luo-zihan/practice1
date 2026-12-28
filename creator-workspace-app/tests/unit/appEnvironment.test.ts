import { describe, expect, it } from 'vitest';
import { resolveAppEnvironment } from '@/lib/env/appEnvironment';

describe('resolveAppEnvironment', () => {
  it('passes through a valid explicit value', () => {
    expect(resolveAppEnvironment('preview')).toBe('preview');
  });

  it('falls back to development when unset outside production NODE_ENV', () => {
    expect(resolveAppEnvironment(undefined)).toBe('development');
  });

  it('throws on an invalid explicit value instead of silently ignoring it', () => {
    expect(() => resolveAppEnvironment('staging')).toThrow(/Invalid EXPO_PUBLIC_APP_ENV value/);
  });
});
