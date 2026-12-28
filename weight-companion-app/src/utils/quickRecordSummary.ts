import type { WeightEntry } from '../types';

/**
 * 首頁快速紀錄摘要要顯示的「今日體重」,固定只看當天(起床/記錄當下所在日期)的紀錄,
 * 不像我的頁的「目前體重」會往回找最近一筆——這裡就是要反映「今天記了沒」。
 * 沒有當天資料回傳 null,呼叫端顯示「尚未記錄」,不擠出 0 或沿用前一天的舊值。
 */
export function todayWeightKg(weightEntries: WeightEntry[], date: string): number | null {
  const todays = weightEntries.filter((w) => w.date === date);
  if (todays.length === 0) return null;
  const sorted = [...todays].sort((a, b) => (a.date + a.time).localeCompare(b.date + b.time));
  return sorted[sorted.length - 1].weightKg;
}
