import { describe, expect, it } from 'vitest';
import { darkTheme } from '@/theme/darkTheme';
import { lightTheme } from '@/theme/lightTheme';
import { radius } from '@/theme/tokens/radius';
import { spacing } from '@/theme/tokens/spacing';
import { typography } from '@/theme/tokens/typography';

const APPROVED_SPACING_VALUES = new Set(Object.values(spacing));
const APPROVED_RADIUS_VALUES = new Set(Object.values(radius));

describe('theme tokens', () => {
  it('light and dark themes expose the exact same semantic color keys', () => {
    const lightKeys = Object.keys(lightTheme.colors).sort();
    const darkKeys = Object.keys(darkTheme.colors).sort();
    expect(darkKeys).toEqual(lightKeys);
  });

  it('has no duplicate semantic color key within a single theme', () => {
    for (const theme of [lightTheme, darkTheme]) {
      const keys = Object.keys(theme.colors);
      expect(new Set(keys).size).toBe(keys.length);
    }
  });

  it('every spacing token is on the approved 4dp-based scale', () => {
    for (const value of Object.values(spacing)) {
      expect(value % 4).toBe(0);
      expect(APPROVED_SPACING_VALUES.has(value)).toBe(true);
    }
  });

  it('radius tokens match the official table', () => {
    expect(radius).toEqual({
      none: 0,
      xs: 4,
      sm: 8,
      md: 12,
      lg: 16,
      xl: 20,
      xxl: 24,
      full: 999,
    });
    for (const value of Object.values(radius)) {
      expect(APPROVED_RADIUS_VALUES.has(value)).toBe(true);
    }
  });

  it('every typography token has a positive fontSize and a larger lineHeight', () => {
    for (const token of Object.values(typography)) {
      expect(token.fontSize).toBeGreaterThan(0);
      expect(token.lineHeight).toBeGreaterThan(token.fontSize);
    }
  });

  it('component touch targets meet the 48dp minimum', () => {
    expect(lightTheme.components.touch.minimum).toBeGreaterThanOrEqual(48);
    expect(lightTheme.components.button.heightMinimum).toBeGreaterThanOrEqual(48);
    expect(lightTheme.components.iconButton.size).toBeGreaterThanOrEqual(48);
    expect(lightTheme.layout.touchMinimum).toBeGreaterThanOrEqual(48);
  });

  it('theme objects cannot be mutated at runtime', () => {
    expect(() => {
      // @ts-expect-error intentionally violating readonly to prove runtime immutability
      lightTheme.colors.background = '#000000';
    }).toThrow();

    expect(() => {
      // @ts-expect-error intentionally violating readonly to prove runtime immutability
      darkTheme.spacing.space4 = 999;
    }).toThrow();
  });
});
