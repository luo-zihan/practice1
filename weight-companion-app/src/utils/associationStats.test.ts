import { describe, expect, it } from 'vitest';
import {
  activityVsSameDaySleepQuality, mainMealVsSameDayParticipation, sleepDurationVsNextDayActivity,
  sleepQualityVsNextDayMainCompletion, waterGoalVsSameDayMainCompletion,
} from './associationStats';
import type { DailyStatus, ExerciseEntry, FoodEntry, SleepEntry, WaterEntry } from '../types';

function sleep(date: string, sleepAt: string, wakeAt: string, overrides: Partial<SleepEntry> = {}): SleepEntry {
  return { id: `s_${date}`, date, sleepAt, wakeAt, sleepType: 'main', ...overrides };
}
function exercise(date: string, minutes: number): ExerciseEntry {
  return { id: `e_${date}`, date, type: 'walk', minutes, intensity: 'medium', feeling: 3, discomfort: 'none', createdAt: '' };
}
function water(date: string, amountMl: number): WaterEntry {
  return { id: `w_${date}`, date, amountMl, createdAt: '' };
}
function meal(date: string): FoodEntry {
  return { id: `f_${date}`, date, mealType: 'breakfast', items: [], createdAt: '' };
}

describe('sleepDurationVsNextDayActivity(睡眠時長與隔日活動分鐘)', () => {
  it('10. 少於 7 個配對日時回傳 null(正式空狀態)', () => {
    const sleepEntries: SleepEntry[] = [];
    const exerciseEntries: ExerciseEntry[] = [];
    for (let i = 0; i < 5; i++) {
      const d = `2026-08-0${i + 1}`;
      const nd = `2026-08-0${i + 2}`;
      sleepEntries.push(sleep(d, `${d}T23:00`, `${nd}T07:00`));
      exerciseEntries.push(exercise(nd, 20));
    }
    expect(sleepDurationVsNextDayActivity(sleepEntries, exerciseEntries)).toBeNull();
  });

  it('11. predictor 零變異(每晚睡眠時長完全相同)時回傳 null,不硬湊出錯誤關聯', () => {
    const sleepEntries: SleepEntry[] = [];
    const exerciseEntries: ExerciseEntry[] = [];
    for (let i = 1; i <= 8; i++) {
      const d = `2026-08-${String(i).padStart(2, '0')}`;
      const nd = `2026-08-${String(i + 1).padStart(2, '0')}`;
      sleepEntries.push(sleep(d, `${d}T23:00`, `${nd}T07:00`)); // 每晚都固定 8 小時,零變異
      exerciseEntries.push(exercise(nd, 10 + i));
    }
    expect(sleepDurationVsNextDayActivity(sleepEntries, exerciseEntries)).toBeNull();
  });

  it('資料足夠且有變異時,正確分組並回傳兩組平均值', () => {
    const sleepEntries: SleepEntry[] = [];
    const exerciseEntries: ExerciseEntry[] = [];
    // 4 天睡 9 小時、隔日活動 30 分鐘;4 天睡 5 小時、隔日活動 10 分鐘
    for (let i = 1; i <= 8; i++) {
      const d = `2026-08-${String(i).padStart(2, '0')}`;
      const nd = `2026-08-${String(i + 1).padStart(2, '0')}`;
      const longSleep = i <= 4;
      sleepEntries.push(sleep(d, `${d}T${longSleep ? '22:00' : '23:00'}`, `${nd}T${longSleep ? '07:00' : '04:00'}`));
      exerciseEntries.push(exercise(nd, longSleep ? 30 : 10));
    }
    const result = sleepDurationVsNextDayActivity(sleepEntries, exerciseEntries);
    expect(result).not.toBeNull();
    expect(result!.pairCount).toBe(8);
    expect(result!.higherGroupAvgOutcome).toBe(30);
    expect(result!.lowerGroupAvgOutcome).toBe(10);
  });
});

describe('sleepQualityVsNextDayMainCompletion', () => {
  it('隔日主線完成狀態依 dayStatus 的 full 判定,樣本足夠時正確分組', () => {
    const sleepEntries: SleepEntry[] = [];
    const dayStatusMap: Record<string, DailyStatus> = {};
    for (let i = 1; i <= 8; i++) {
      const d = `2026-08-${String(i).padStart(2, '0')}`;
      const nd = `2026-08-${String(i + 1).padStart(2, '0')}`;
      const goodQuality = i <= 4;
      sleepEntries.push(sleep(d, `${d}T23:00`, `${nd}T07:00`, { quality: goodQuality ? 5 : 1 }));
      dayStatusMap[nd] = goodQuality ? 'full' : 'participated';
    }
    const result = sleepQualityVsNextDayMainCompletion(sleepEntries, dayStatusMap);
    expect(result).not.toBeNull();
    expect(result!.higherGroupAvgOutcome).toBe(1);
    expect(result!.lowerGroupAvgOutcome).toBe(0);
  });
});

describe('waterGoalVsSameDayMainCompletion(布林 predictor)', () => {
  it('飲水達標/未達標兩組正確比較,樣本不足時回傳 null', () => {
    const waterEntries: WaterEntry[] = [];
    const dayStatusMap: Record<string, DailyStatus> = {};
    for (let i = 1; i <= 8; i++) {
      const d = `2026-08-${String(i).padStart(2, '0')}`;
      const met = i <= 4;
      waterEntries.push(water(d, met ? 2500 : 500));
      dayStatusMap[d] = met ? 'full' : 'basic';
    }
    const result = waterGoalVsSameDayMainCompletion(waterEntries, dayStatusMap, 2000);
    expect(result).not.toBeNull();
    expect(result!.higherGroupAvgOutcome).toBe(1);
    expect(result!.lowerGroupAvgOutcome).toBe(0);

    expect(waterGoalVsSameDayMainCompletion(waterEntries.slice(0, 5), dayStatusMap, 2000)).toBeNull();
  });
});

describe('mainMealVsSameDayParticipation', () => {
  it('沒有記錄且沒有 dayStatus 的日期不會產生假配對', () => {
    const foodEntries: FoodEntry[] = [meal('2026-08-01')];
    const dayStatusMap: Record<string, DailyStatus> = { '2026-08-01': 'full' };
    const result = mainMealVsSameDayParticipation(foodEntries, dayStatusMap);
    expect(result).toBeNull(); // 只有 1 天配對,遠低於門檻
  });
});

describe('activityVsSameDaySleepQuality', () => {
  it('只用兩邊都有值的同一天配對', () => {
    const exerciseEntries: ExerciseEntry[] = [exercise('2026-08-01', 30)];
    const sleepEntries: SleepEntry[] = [sleep('2026-08-02', '2026-08-01T23:00', '2026-08-02T07:00', { quality: 4 })];
    // 日期不同天,配對不到,樣本數 0 < 門檻
    expect(activityVsSameDaySleepQuality(exerciseEntries, sleepEntries)).toBeNull();
  });
});
