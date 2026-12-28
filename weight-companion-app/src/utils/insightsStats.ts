import type { ExerciseEntry, FoodEntry, WaterEntry, WeightEntry } from '../types';
import { DANGEROUS_EXERCISE_DISCOMFORT } from '../stores/recordStore';
import { distinctDateCount } from './insightsTrend';

/**
 * 分析頁「習慣」用的每類別統計,單一函式各自對已經依日期區間過濾好的 entries 陣列做「一次掃描」,
 * 不在元件裡對整份 records 重複過濾多次,也不建立第二套資料來源——輸入永遠是 recordStore 原始
 * entries 的子集合。沒有資料時該回傳 null 的欄位一律回傳 null,不擠出 0 或 NaN。
 */

export interface WaterStatsSummary {
  daysWithRecord: number;
  avgMlPerDay: number | null;
  goalMetDays: number | null;
}

export function computeWaterStats(entries: WaterEntry[], goalMl?: number): WaterStatsSummary {
  const byDate = new Map<string, number>();
  entries.forEach((e) => byDate.set(e.date, (byDate.get(e.date) ?? 0) + e.amountMl));
  const daysWithRecord = byDate.size;
  if (daysWithRecord === 0) return { daysWithRecord: 0, avgMlPerDay: null, goalMetDays: null };
  const total = [...byDate.values()].reduce((a, b) => a + b, 0);
  const avgMlPerDay = Math.round(total / daysWithRecord);
  const goalMetDays = goalMl != null && goalMl > 0 ? [...byDate.values()].filter((ml) => ml >= goalMl).length : null;
  return { daysWithRecord, avgMlPerDay, goalMetDays };
}

export interface FoodStatsSummary {
  daysWithRecord: number;
  avgMainMealsPerDay: number | null;
  twoMainMealDays: number;
}

/** 只算「主要餐次」(排除飲品),和既有 food_log_two_meals 任務的判定基準一致 */
export function computeFoodStats(entries: FoodEntry[]): FoodStatsSummary {
  const mainEntries = entries.filter((f) => f.mealType !== 'drink');
  const byDate = new Map<string, number>();
  mainEntries.forEach((f) => byDate.set(f.date, (byDate.get(f.date) ?? 0) + 1));
  const daysWithRecord = byDate.size;
  if (daysWithRecord === 0) return { daysWithRecord: 0, avgMainMealsPerDay: null, twoMainMealDays: 0 };
  const total = [...byDate.values()].reduce((a, b) => a + b, 0);
  const avgMainMealsPerDay = Math.round((total / daysWithRecord) * 10) / 10;
  const twoMainMealDays = [...byDate.values()].filter((c) => c >= 2).length;
  return { daysWithRecord, avgMainMealsPerDay, twoMainMealDays };
}

export interface ActivityStatsSummary {
  daysWithRecord: number;
  totalMinutes: number;
  avgMinutesPerDay: number | null;
}

/** 排除危險不適症狀的紀錄,和既有活動任務(activity_accumulate_20 等)算分鐘數的基準一致 */
export function computeActivityStats(entries: ExerciseEntry[]): ActivityStatsSummary {
  const safeEntries = entries.filter((e) => !DANGEROUS_EXERCISE_DISCOMFORT.includes(e.discomfort as typeof DANGEROUS_EXERCISE_DISCOMFORT[number]));
  const daysWithRecord = distinctDateCount(safeEntries, (e) => e.date);
  const totalMinutes = safeEntries.reduce((a, e) => a + e.minutes, 0);
  return { daysWithRecord, totalMinutes, avgMinutesPerDay: daysWithRecord > 0 ? Math.round(totalMinutes / daysWithRecord) : null };
}

/** 體重紀錄天數:同一天多筆體重只算一天,不得當成多天 */
export function computeWeightRecordDays(entries: WeightEntry[]): number {
  return distinctDateCount(entries, (w) => w.date);
}
