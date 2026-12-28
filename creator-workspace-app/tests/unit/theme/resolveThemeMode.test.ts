import { describe, expect, it } from 'vitest';
import { resolveThemeMode } from '@/theme/resolveThemeMode';

describe('resolveThemeMode', () => {
  it('forces light regardless of system scheme', () => {
    expect(resolveThemeMode('light', 'dark')).toBe('light');
    expect(resolveThemeMode('light', 'light')).toBe('light');
    expect(resolveThemeMode('light', null)).toBe('light');
  });

  it('forces dark regardless of system scheme', () => {
    expect(resolveThemeMode('dark', 'light')).toBe('dark');
    expect(resolveThemeMode('dark', 'dark')).toBe('dark');
    expect(resolveThemeMode('dark', undefined)).toBe('dark');
  });

  it('system mode follows the system scheme when it is exactly "dark"', () => {
    expect(resolveThemeMode('system', 'dark')).toBe('dark');
  });

  it('system mode falls back to light for anything that is not exactly "dark"', () => {
    expect(resolveThemeMode('system', 'light')).toBe('light');
    expect(resolveThemeMode('system', 'unspecified')).toBe('light');
    expect(resolveThemeMode('system', null)).toBe('light');
    expect(resolveThemeMode('system', undefined)).toBe('light');
  });
});
