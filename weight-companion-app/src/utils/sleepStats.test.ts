import { describe, expect, it } from 'vitest';
import { averageMainDurationMinutes, averageMainSleepQuality, daysWithMainSleep } from './sleepStats';
import type { SleepEntry } from '../types';

function entry(overrides: Partial<SleepEntry>): SleepEntry {
  return {
    id: `e_${Math.random()}`, date: '2026-08-01', sleepAt: '2026-08-01T23:00', wakeAt: '2026-08-02T07:00', sleepType: 'main', ...overrides,
  };
}

describe('averageMainDurationMinutes(只用主要睡眠計算,小睡不混入)', () => {
  it('沒有任何紀錄時回傳 null,不回傳 0 或 NaN', () => {
    expect(averageMainDurationMinutes([])).toBeNull();
  });

  it('只有小睡、沒有主要睡眠時回傳 null', () => {
    const nap = entry({ sleepType: 'nap', sleepAt: '2026-08-01T13:00', wakeAt: '2026-08-01T13:30' });
    expect(averageMainDurationMinutes([nap])).toBeNull();
  });

  it('主要睡眠與小睡混在同一份資料時,平均值不受小睡影響', () => {
    const main1 = entry({ date: '2026-08-01', sleepAt: '2026-08-01T23:00', wakeAt: '2026-08-02T07:00' }); // 8h
    const main2 = entry({ date: '2026-08-02', sleepAt: '2026-08-02T23:00', wakeAt: '2026-08-03T05:00' }); // 6h
    const nap = entry({ date: '2026-08-01', sleepType: 'nap', sleepAt: '2026-08-01T13:00', wakeAt: '2026-08-01T14:00' }); // 1h,不該被算進去
    const avg = averageMainDurationMinutes([main1, main2, nap]);
    expect(avg).toBe(7 * 60); // (8h+6h)/2,不是 (8h+6h+1h)/3
  });
});

describe('daysWithMainSleep', () => {
  it('只計算有主要睡眠的不同日期,小睡不算', () => {
    const main = entry({ date: '2026-08-01' });
    const nap = entry({ date: '2026-08-02', sleepType: 'nap' });
    expect(daysWithMainSleep([main, nap])).toBe(1);
  });
});

describe('averageMainSleepQuality(品質是選填欄位,只計入有填的紀錄)', () => {
  it('完全沒有品質資料時回傳 null,不回傳 0', () => {
    const main = entry({ quality: undefined });
    expect(averageMainSleepQuality([main])).toBeNull();
  });

  it('只計入有填品質的主要睡眠,忽略沒填的與小睡', () => {
    const main1 = entry({ quality: 4 });
    const main2 = entry({ quality: undefined });
    const nap = entry({ sleepType: 'nap', quality: 1 });
    expect(averageMainSleepQuality([main1, main2, nap])).toBe(4);
  });
});
