import { describe, expect, it } from 'vitest';
import {
  computeDurationMinutes, findConflictingMainSleep, isDurationImplausible, splitDurationLabel, toDateTimeLocalString,
} from './sleepInput';
import type { SleepEntry } from '../types';

describe('computeDurationMinutes(跨日與同日睡眠時長計算)', () => {
  it('1. 23:30 入睡、07:30 起床(跨午夜),計算為 8 小時', () => {
    const minutes = computeDurationMinutes('2026-08-01T23:30', '2026-08-02T07:30');
    expect(minutes).toBe(8 * 60);
  });

  it('2. 同一天 02:00 入睡、10:00 起床,計算為 8 小時', () => {
    const minutes = computeDurationMinutes('2026-08-01T02:00', '2026-08-01T10:00');
    expect(minutes).toBe(8 * 60);
  });

  it('3. 起床早於入睡時回傳 null(阻擋儲存)', () => {
    expect(computeDurationMinutes('2026-08-01T08:00', '2026-08-01T07:00')).toBeNull();
  });

  it('4. 起床等於入睡(零時長)回傳 null,不可儲存', () => {
    expect(computeDurationMinutes('2026-08-01T07:00', '2026-08-01T07:00')).toBeNull();
  });

  it('輸入無法解析的時間字串時回傳 null,不回傳 NaN', () => {
    expect(computeDurationMinutes('not-a-date', '2026-08-01T07:00')).toBeNull();
    expect(computeDurationMinutes('2026-08-01T07:00', 'not-a-date')).toBeNull();
  });
});

describe('isDurationImplausible(單次睡眠超過24小時需要額外確認)', () => {
  it('24 小時整不算超過(邊界值仍視為合理)', () => {
    expect(isDurationImplausible(24 * 60)).toBe(false);
  });

  it('超過 24 小時視為不合理,需要額外確認', () => {
    expect(isDurationImplausible(24 * 60 + 1)).toBe(true);
  });
});

describe('splitDurationLabel', () => {
  it('把分鐘數拆成「X 小時 Y 分鐘」', () => {
    expect(splitDurationLabel(480)).toEqual({ hours: 8, minutes: 0 });
    expect(splitDurationLabel(90)).toEqual({ hours: 1, minutes: 30 });
    expect(splitDurationLabel(45)).toEqual({ hours: 0, minutes: 45 });
  });
});

describe('findConflictingMainSleep(同一起床日期只保留一筆主要睡眠)', () => {
  function makeEntry(overrides: Partial<SleepEntry> = {}): SleepEntry {
    return {
      id: 'e1', date: '2026-08-02', sleepAt: '2026-08-01T23:00', wakeAt: '2026-08-02T07:00', sleepType: 'main', ...overrides,
    };
  }

  it('同一天已有主要睡眠,且這次也要存主要睡眠時,回傳既有那筆', () => {
    const existing = makeEntry();
    const conflict = findConflictingMainSleep([existing], '2026-08-02', 'main');
    expect(conflict?.id).toBe('e1');
  });

  it('這次要存的是小睡,不檢查衝突,回傳 undefined', () => {
    const existing = makeEntry();
    expect(findConflictingMainSleep([existing], '2026-08-02', 'nap')).toBeUndefined();
  });

  it('排除掉正在編輯的那筆自己,不會誤判成跟自己衝突', () => {
    const existing = makeEntry();
    expect(findConflictingMainSleep([existing], '2026-08-02', 'main', 'e1')).toBeUndefined();
  });

  it('舊資料沒有 sleepType 欄位時視為主要睡眠', () => {
    const legacy = makeEntry({ sleepType: undefined });
    expect(findConflictingMainSleep([legacy], '2026-08-02', 'main')?.id).toBe('e1');
  });

  it('不同日期不算衝突', () => {
    const existing = makeEntry({ date: '2026-08-01' });
    expect(findConflictingMainSleep([existing], '2026-08-02', 'main')).toBeUndefined();
  });
});

describe('toDateTimeLocalString(編輯既有紀錄時回填欄位,需與本地時區一致)', () => {
  it('與 computeDurationMinutes 搭配時往返轉換不會改變時長(本地時間往返一致)', () => {
    const sleepIso = new Date('2026-08-01T23:30').toISOString();
    const wakeIso = new Date('2026-08-02T07:30').toISOString();
    const roundTrippedSleep = toDateTimeLocalString(sleepIso);
    const roundTrippedWake = toDateTimeLocalString(wakeIso);
    expect(computeDurationMinutes(roundTrippedSleep, roundTrippedWake)).toBe(8 * 60);
  });
});
