import { describe, expect, it } from 'vitest';
import { formatWeightDifference } from './unitUtil';

describe('formatWeightDifference', () => {
  it('目標低於目前體重時不顯示負號,三語文案正確(公制)', () => {
    expect(formatWeightDifference(70, 55, 'kg', 'zh-TW')).toBe('比目前體重少 15.0 kg');
    expect(formatWeightDifference(70, 55, 'kg', 'zh-CN')).toBe('比目前体重少 15.0 kg');
    expect(formatWeightDifference(70, 55, 'kg', 'en')).toBe('15.0 kg below your current weight');
  });

  it('目標高於目前體重時三語文案正確(公制)', () => {
    expect(formatWeightDifference(48, 52, 'kg', 'zh-TW')).toBe('比目前體重多 4.0 kg');
    expect(formatWeightDifference(48, 52, 'kg', 'zh-CN')).toBe('比目前体重多 4.0 kg');
    expect(formatWeightDifference(48, 52, 'kg', 'en')).toBe('4.0 kg above your current weight');
  });

  it('目標等於目前體重時顯示相同,不帶數字', () => {
    expect(formatWeightDifference(60, 60, 'kg', 'zh-TW')).toBe('與目前體重相同');
    expect(formatWeightDifference(60, 60, 'kg', 'zh-CN')).toBe('与目前体重相同');
    expect(formatWeightDifference(60, 60, 'kg', 'en')).toBe('Same as your current weight');
  });

  it('英制單位正確換算並顯示 lb,不顯示 kg', () => {
    const text = formatWeightDifference(70, 55, 'lb', 'en')!;
    expect(text).toContain('lb');
    expect(text).not.toContain('kg');
    // 15kg 差值換算成 lb 約 33.1
    expect(text).toBe('33.1 lb below your current weight');
  });

  it('缺少目前或目標體重時回傳 null', () => {
    expect(formatWeightDifference(undefined, 55, 'kg', 'zh-TW')).toBeNull();
    expect(formatWeightDifference(70, undefined, 'kg', 'zh-TW')).toBeNull();
  });

  it('輸出結果不含負號', () => {
    const text = formatWeightDifference(70, 55, 'kg', 'zh-TW')!;
    expect(text).not.toContain('-');
  });
});
