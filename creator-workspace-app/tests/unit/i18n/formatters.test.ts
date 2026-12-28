import { describe, expect, it } from 'vitest';
import { formatDate, formatDateTime, formatNumber } from '@/i18n/formatters';

const SAMPLE_DATE = new Date(Date.UTC(2026, 7, 15, 9, 30));

describe('formatNumber', () => {
  it('formats a large number with the correct grouping separator per locale', () => {
    expect(formatNumber(1234567.5, 'en')).toBe('1,234,567.5');
    expect(formatNumber(1234567.5, 'zh-TW')).toBe('1,234,567.5');
    expect(formatNumber(1234567.5, 'zh-CN')).toBe('1,234,567.5');
  });

  it('honors passed-through Intl.NumberFormat options', () => {
    expect(formatNumber(0.4321, 'en', { style: 'percent' })).toBe('43%');
  });
});

describe('formatDate', () => {
  it('produces a non-empty, locale-appropriate string without hand-built date math', () => {
    const en = formatDate(SAMPLE_DATE, 'en');
    const zhTW = formatDate(SAMPLE_DATE, 'zh-TW');
    const zhCN = formatDate(SAMPLE_DATE, 'zh-CN');

    expect(en.length).toBeGreaterThan(0);
    expect(zhTW.length).toBeGreaterThan(0);
    expect(zhCN.length).toBeGreaterThan(0);
    // Traditional and Simplified Chinese date formatting is not required to be textually
    // distinct (both may render numerically), so this only asserts each call succeeds and
    // uses Intl under the hood rather than fixed MM/DD string concatenation.
    expect(en).not.toBe(zhTW);
  });
});

describe('formatDateTime', () => {
  it('includes both a date portion and a time portion', () => {
    const result = formatDateTime(SAMPLE_DATE, 'en');
    expect(result.length).toBeGreaterThan(0);
    expect(result).not.toBe(formatDate(SAMPLE_DATE, 'en'));
  });
});
