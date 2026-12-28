import { describe, expect, it } from 'vitest';
import { contrastRatio } from '@/lib/contrast';
import { darkTheme } from '@/theme/darkTheme';
import { lightTheme } from '@/theme/lightTheme';

const WCAG_AA_TEXT_MINIMUM = 4.5;

describe('contrastRatio (pure function)', () => {
  it('black on white is 21:1', () => {
    expect(contrastRatio('#000000', '#FFFFFF')).toBeCloseTo(21, 3);
  });

  it('a color against itself is 1:1', () => {
    expect(contrastRatio('#7869BE', '#7869BE')).toBeCloseTo(1, 5);
  });

  it('is symmetric regardless of argument order', () => {
    expect(contrastRatio('#302E36', '#F8F7FA')).toBeCloseTo(
      contrastRatio('#F8F7FA', '#302E36'),
      10,
    );
  });
});

describe('semantic color contrast baseline (WCAG AA, >= 4.5:1)', () => {
  it('light: textPrimary on background', () => {
    expect(
      contrastRatio(lightTheme.colors.textPrimary, lightTheme.colors.background),
    ).toBeGreaterThanOrEqual(WCAG_AA_TEXT_MINIMUM);
  });

  it('light: textSecondary on background', () => {
    expect(
      contrastRatio(lightTheme.colors.textSecondary, lightTheme.colors.background),
    ).toBeGreaterThanOrEqual(WCAG_AA_TEXT_MINIMUM);
  });

  it('light: actionPrimaryText on actionPrimary', () => {
    expect(
      contrastRatio(lightTheme.colors.actionPrimaryText, lightTheme.colors.actionPrimary),
    ).toBeGreaterThanOrEqual(WCAG_AA_TEXT_MINIMUM);
  });

  it('dark: textPrimary on background', () => {
    expect(
      contrastRatio(darkTheme.colors.textPrimary, darkTheme.colors.background),
    ).toBeGreaterThanOrEqual(WCAG_AA_TEXT_MINIMUM);
  });

  it('dark: textSecondary on background', () => {
    expect(
      contrastRatio(darkTheme.colors.textSecondary, darkTheme.colors.background),
    ).toBeGreaterThanOrEqual(WCAG_AA_TEXT_MINIMUM);
  });

  it('dark: actionPrimaryText on actionPrimary', () => {
    expect(
      contrastRatio(darkTheme.colors.actionPrimaryText, darkTheme.colors.actionPrimary),
    ).toBeGreaterThanOrEqual(WCAG_AA_TEXT_MINIMUM);
  });
});
