import { describe, expect, it } from 'vitest';
import { todayWeightKg } from './quickRecordSummary';
import type { WeightEntry } from '../types';

function entry(overrides: Partial<WeightEntry> = {}): WeightEntry {
  return {
    id: `e_${Math.random()}`, date: '2026-08-01', time: '08:00', weightKg: 69, context: 'morning', ...overrides,
  };
}

describe('todayWeightKg(首頁「今日體重」摘要,只看當天的紀錄)', () => {
  it('當天沒有任何紀錄時回傳 null,不回傳 0 或沿用其他天的舊值', () => {
    const yesterday = entry({ date: '2026-07-31', weightKg: 70 });
    expect(todayWeightKg([yesterday], '2026-08-01')).toBeNull();
  });

  it('當天有一筆紀錄時回傳該筆體重', () => {
    const today = entry({ date: '2026-08-01', weightKg: 69 });
    expect(todayWeightKg([today], '2026-08-01')).toBe(69);
  });

  it('當天多筆紀錄時回傳時間最晚的一筆(最新量測值)', () => {
    const morning = entry({ date: '2026-08-01', time: '07:00', weightKg: 70 });
    const evening = entry({ date: '2026-08-01', time: '20:00', weightKg: 69.2 });
    expect(todayWeightKg([morning, evening], '2026-08-01')).toBe(69.2);
  });

  it('不同日期的紀錄不互相影響', () => {
    const today = entry({ date: '2026-08-01', weightKg: 69 });
    const other = entry({ date: '2026-08-02', weightKg: 68 });
    expect(todayWeightKg([today, other], '2026-08-01')).toBe(69);
    expect(todayWeightKg([today, other], '2026-08-02')).toBe(68);
  });
});
