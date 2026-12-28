import { describe, expect, it } from 'vitest';
import { isValidMinutes, parseOptionalNonNegative } from './activityInput';

describe('isValidMinutes(活動分鐘數必填,且不可接受 NaN/Infinity/負數/0)', () => {
  it('大於 0 的一般數字有效', () => {
    expect(isValidMinutes('10')).toBe(true);
    expect(isValidMinutes('0.5')).toBe(true);
  });

  it('空字串無效', () => {
    expect(isValidMinutes('')).toBe(false);
    expect(isValidMinutes('   ')).toBe(false);
  });

  it('0 與負數無效', () => {
    expect(isValidMinutes('0')).toBe(false);
    expect(isValidMinutes('-5')).toBe(false);
  });

  it('NaN 無效', () => {
    expect(isValidMinutes('abc')).toBe(false);
  });

  it('Infinity 無效(不可因為字面上「大於 0」就誤判為合法)', () => {
    expect(isValidMinutes('Infinity')).toBe(false);
    expect(isValidMinutes('1e999')).toBe(false);
  });
});

describe('parseOptionalNonNegative(步數/距離/熱量選填,未填時回傳 undefined,不擋儲存)', () => {
  it('空字串回傳 undefined', () => {
    expect(parseOptionalNonNegative('')).toBeUndefined();
    expect(parseOptionalNonNegative('   ')).toBeUndefined();
  });

  it('合法非負數回傳數值本身', () => {
    expect(parseOptionalNonNegative('8000')).toBe(8000);
    expect(parseOptionalNonNegative('0')).toBe(0);
    expect(parseOptionalNonNegative('3.5')).toBe(3.5);
  });

  it('負數／NaN／Infinity 視同未填,回傳 undefined,不回傳非法數值', () => {
    expect(parseOptionalNonNegative('-1')).toBeUndefined();
    expect(parseOptionalNonNegative('abc')).toBeUndefined();
    expect(parseOptionalNonNegative('Infinity')).toBeUndefined();
  });
});
