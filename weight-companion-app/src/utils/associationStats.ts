import type { DailyStatus, ExerciseEntry, FoodEntry, SleepEntry, WaterEntry } from '../types';
import { addDays } from '../services/dateUtil';
import { computeDurationMinutes } from './sleepInput';

/** 至少要有這麼多組「兩邊都有值」的配對日,才顯示可能關聯,樣本太少一律走空狀態 */
export const MIN_ASSOCIATION_PAIRS = 7;

const PARTICIPATED_STATUSES: DailyStatus[] = ['full', 'basic', 'participated'];

function isMainSleep(e: SleepEntry): boolean {
  return (e.sleepType ?? 'main') === 'main';
}

function median(values: number[]): number {
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 !== 0 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
}

export interface AssociationResult {
  pairCount: number;
  /** 「較高／達標」那組:predictor >= threshold */
  higherGroupSize: number;
  higherGroupAvgOutcome: number;
  /** 「較低／未達標」那組:predictor < threshold */
  lowerGroupSize: number;
  lowerGroupAvgOutcome: number;
}

/**
 * 依 threshold 把配對分成兩組比較 outcome 平均值,是本輪「簡單分組比較」的核心函式。
 * 樣本數不足(< MIN_ASSOCIATION_PAIRS)或 predictor 零變異(threshold 分不出兩個非空的組,
 * 例如全部配對的 predictor 都相同)一律回傳 null,呼叫端顯示正式空狀態,不硬湊一個關聯出來。
 */
function splitCompare(pairs: { predictor: number; outcome: number }[], threshold: number): AssociationResult | null {
  if (pairs.length < MIN_ASSOCIATION_PAIRS) return null;
  const higherGroup = pairs.filter((p) => p.predictor >= threshold);
  const lowerGroup = pairs.filter((p) => p.predictor < threshold);
  if (higherGroup.length === 0 || lowerGroup.length === 0) return null;
  const avg = (arr: typeof pairs) => arr.reduce((a, p) => a + p.outcome, 0) / arr.length;
  return {
    pairCount: pairs.length,
    higherGroupSize: higherGroup.length,
    higherGroupAvgOutcome: avg(higherGroup),
    lowerGroupSize: lowerGroup.length,
    lowerGroupAvgOutcome: avg(lowerGroup),
  };
}

function mainSleepDurationByDate(sleepEntries: SleepEntry[]): Map<string, number> {
  const map = new Map<string, number>();
  sleepEntries.filter(isMainSleep).forEach((e) => {
    const minutes = computeDurationMinutes(e.sleepAt, e.wakeAt);
    if (minutes != null) map.set(e.date, minutes);
  });
  return map;
}

function mainSleepQualityByDate(sleepEntries: SleepEntry[]): Map<string, number> {
  const map = new Map<string, number>();
  sleepEntries.filter(isMainSleep).forEach((e) => { if (e.quality != null) map.set(e.date, e.quality); });
  return map;
}

function activityMinutesByDate(exerciseEntries: ExerciseEntry[]): Map<string, number> {
  const map = new Map<string, number>();
  exerciseEntries.forEach((e) => map.set(e.date, (map.get(e.date) ?? 0) + e.minutes));
  return map;
}

/** 睡眠時長(起床日期 D)與隔日(D+1)活動分鐘數 */
export function sleepDurationVsNextDayActivity(sleepEntries: SleepEntry[], exerciseEntries: ExerciseEntry[]): AssociationResult | null {
  const durationByDate = mainSleepDurationByDate(sleepEntries);
  const activityByDate = activityMinutesByDate(exerciseEntries);
  const pairs: { predictor: number; outcome: number }[] = [];
  durationByDate.forEach((minutes, date) => {
    const nextDayActivity = activityByDate.get(addDays(date, 1));
    if (nextDayActivity != null) pairs.push({ predictor: minutes, outcome: nextDayActivity });
  });
  return splitCompare(pairs, median(pairs.map((p) => p.predictor)));
}

/** 睡眠品質(起床日期 D)與隔日(D+1)主線是否全部完成(full) */
export function sleepQualityVsNextDayMainCompletion(
  sleepEntries: SleepEntry[],
  dayStatusMap: Record<string, DailyStatus>
): AssociationResult | null {
  const qualityByDate = mainSleepQualityByDate(sleepEntries);
  const pairs: { predictor: number; outcome: number }[] = [];
  qualityByDate.forEach((quality, date) => {
    const status = dayStatusMap[addDays(date, 1)];
    if (status != null) pairs.push({ predictor: quality, outcome: status === 'full' ? 1 : 0 });
  });
  return splitCompare(pairs, median(pairs.map((p) => p.predictor)));
}

/** 當日飲水是否達標與當日主線是否全部完成(full) */
export function waterGoalVsSameDayMainCompletion(
  waterEntries: WaterEntry[],
  dayStatusMap: Record<string, DailyStatus>,
  goalMl: number
): AssociationResult | null {
  const totalByDate = new Map<string, number>();
  waterEntries.forEach((e) => totalByDate.set(e.date, (totalByDate.get(e.date) ?? 0) + e.amountMl));
  const pairs: { predictor: number; outcome: number }[] = [];
  totalByDate.forEach((total, date) => {
    const status = dayStatusMap[date];
    if (status != null) pairs.push({ predictor: total >= goalMl ? 1 : 0, outcome: status === 'full' ? 1 : 0 });
  });
  return splitCompare(pairs, 1);
}

/** 當日是否有記錄主要餐次與當日參與狀態(full/basic/participated) */
export function mainMealVsSameDayParticipation(
  foodEntries: FoodEntry[],
  dayStatusMap: Record<string, DailyStatus>
): AssociationResult | null {
  const hasMainMealDates = new Set(foodEntries.filter((f) => f.mealType !== 'drink').map((f) => f.date));
  const pairs: { predictor: number; outcome: number }[] = [];
  Object.entries(dayStatusMap).forEach(([date, status]) => {
    if (status == null) return;
    pairs.push({ predictor: hasMainMealDates.has(date) ? 1 : 0, outcome: PARTICIPATED_STATUSES.includes(status) ? 1 : 0 });
  });
  return splitCompare(pairs, 1);
}

/** 當日活動分鐘數與當日(同一起床日期)主要睡眠品質 */
export function activityVsSameDaySleepQuality(exerciseEntries: ExerciseEntry[], sleepEntries: SleepEntry[]): AssociationResult | null {
  const activityByDate = activityMinutesByDate(exerciseEntries);
  const qualityByDate = mainSleepQualityByDate(sleepEntries);
  const pairs: { predictor: number; outcome: number }[] = [];
  activityByDate.forEach((minutes, date) => {
    const quality = qualityByDate.get(date);
    if (quality != null) pairs.push({ predictor: minutes, outcome: quality });
  });
  return splitCompare(pairs, median(pairs.map((p) => p.predictor)));
}
