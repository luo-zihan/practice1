import { describe, expect, it } from 'vitest';
import {
  computeActivityStats, computeFoodStats, computeWaterStats, computeWeightRecordDays,
} from './insightsStats';
import type { ExerciseEntry, FoodEntry, WaterEntry, WeightEntry } from '../types';

describe('computeWaterStats', () => {
  it('1. 7 天飲水平均正確', () => {
    const entries: WaterEntry[] = [
      { id: '1', date: '2026-08-01', amountMl: 500, createdAt: '' },
      { id: '2', date: '2026-08-02', amountMl: 1000, createdAt: '' },
    ];
    const stats = computeWaterStats(entries);
    expect(stats.daysWithRecord).toBe(2);
    expect(stats.avgMlPerDay).toBe(750); // (500+1000)/2
  });

  it('2. 沒有飲水資料時回傳空狀態(daysWithRecord=0,avg 為 null,不是 0 或 NaN)', () => {
    const stats = computeWaterStats([]);
    expect(stats.daysWithRecord).toBe(0);
    expect(stats.avgMlPerDay).toBeNull();
    expect(stats.goalMetDays).toBeNull();
  });

  it('3. 同一天多筆飲水正確加總,但只算一天', () => {
    const entries: WaterEntry[] = [
      { id: '1', date: '2026-08-01', amountMl: 250, createdAt: '' },
      { id: '2', date: '2026-08-01', amountMl: 500, createdAt: '' },
    ];
    const stats = computeWaterStats(entries, 2000);
    expect(stats.daysWithRecord).toBe(1);
    expect(stats.avgMlPerDay).toBe(750);
    expect(stats.goalMetDays).toBe(0); // 750 < 2000,未達標
  });

  it('有正式目標時正確計算達標天數', () => {
    const entries: WaterEntry[] = [
      { id: '1', date: '2026-08-01', amountMl: 2000, createdAt: '' },
      { id: '2', date: '2026-08-02', amountMl: 500, createdAt: '' },
    ];
    const stats = computeWaterStats(entries, 2000);
    expect(stats.goalMetDays).toBe(1);
  });

  it('沒有提供目標時 goalMetDays 為 null,不假設一個目標', () => {
    const entries: WaterEntry[] = [{ id: '1', date: '2026-08-01', amountMl: 2000, createdAt: '' }];
    expect(computeWaterStats(entries).goalMetDays).toBeNull();
  });
});

describe('computeFoodStats', () => {
  function meal(date: string, mealType: FoodEntry['mealType'] = 'breakfast'): FoodEntry {
    return { id: `${date}_${mealType}_${Math.random()}`, date, mealType, items: [], createdAt: '' };
  }

  it('4. 主要餐次天數正確,飲品不算主要餐次', () => {
    const entries: FoodEntry[] = [meal('2026-08-01', 'breakfast'), meal('2026-08-01', 'drink'), meal('2026-08-02', 'lunch')];
    const stats = computeFoodStats(entries);
    expect(stats.daysWithRecord).toBe(2);
    expect(stats.avgMainMealsPerDay).toBe(1); // (1+1)/2,drink 不計入
  });

  it('完成兩個主要餐次的天數正確', () => {
    const entries: FoodEntry[] = [
      meal('2026-08-01', 'breakfast'), meal('2026-08-01', 'lunch'),
      meal('2026-08-02', 'breakfast'),
    ];
    const stats = computeFoodStats(entries);
    expect(stats.twoMainMealDays).toBe(1);
  });

  it('沒有主要餐次資料時回傳空狀態', () => {
    const stats = computeFoodStats([meal('2026-08-01', 'drink')]);
    expect(stats.daysWithRecord).toBe(0);
    expect(stats.avgMainMealsPerDay).toBeNull();
    expect(stats.twoMainMealDays).toBe(0);
  });
});

describe('computeActivityStats', () => {
  function exercise(date: string, minutes: number, discomfort: ExerciseEntry['discomfort'] = 'none'): ExerciseEntry {
    return {
      id: `${date}_${Math.random()}`, date, type: 'walk', minutes, intensity: 'medium', feeling: 3, discomfort, createdAt: '',
    };
  }

  it('5. 活動分鐘數正確加總', () => {
    const entries: ExerciseEntry[] = [exercise('2026-08-01', 10), exercise('2026-08-01', 15), exercise('2026-08-02', 20)];
    const stats = computeActivityStats(entries);
    expect(stats.totalMinutes).toBe(45);
    expect(stats.daysWithRecord).toBe(2);
    expect(stats.avgMinutesPerDay).toBe(23); // round(45/2)
  });

  it('危險不適症狀的紀錄不計入,和既有活動任務判定基準一致', () => {
    const entries: ExerciseEntry[] = [exercise('2026-08-01', 10), exercise('2026-08-01', 30, 'chestPain')];
    const stats = computeActivityStats(entries);
    expect(stats.totalMinutes).toBe(10);
  });

  it('沒有活動資料時回傳空狀態', () => {
    const stats = computeActivityStats([]);
    expect(stats.daysWithRecord).toBe(0);
    expect(stats.totalMinutes).toBe(0);
    expect(stats.avgMinutesPerDay).toBeNull();
  });
});

describe('computeWeightRecordDays', () => {
  it('6. 同一天多筆體重只算一個紀錄日', () => {
    const entries: WeightEntry[] = [
      { id: '1', date: '2026-08-01', time: '07:00', weightKg: 60, context: 'morning' },
      { id: '2', date: '2026-08-01', time: '20:00', weightKg: 60.5, context: 'other' },
      { id: '3', date: '2026-08-02', time: '07:00', weightKg: 60.2, context: 'morning' },
    ];
    expect(computeWeightRecordDays(entries)).toBe(2);
  });

  it('沒有體重資料時回傳 0', () => {
    expect(computeWeightRecordDays([])).toBe(0);
  });
});
