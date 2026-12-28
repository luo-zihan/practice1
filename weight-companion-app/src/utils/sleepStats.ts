import type { SleepEntry } from '../types';
import { computeDurationMinutes } from './sleepInput';

function isMainSleep(e: SleepEntry): boolean {
  return (e.sleepType ?? 'main') === 'main';
}

/**
 * 只用「主要睡眠」計算平均時長,小睡不列入,避免兩種完全不同性質的睡眠被默默混成同一個平均數。
 * 沒有任何有效主要睡眠時長時回傳 null,不回傳 0 或 NaN(0 會被誤讀成「平均睡不到一分鐘」)。
 */
export function averageMainDurationMinutes(entries: SleepEntry[]): number | null {
  const durations = entries
    .filter(isMainSleep)
    .map((e) => computeDurationMinutes(e.sleepAt, e.wakeAt))
    .filter((m): m is number => m != null);
  if (durations.length === 0) return null;
  return Math.round(durations.reduce((a, b) => a + b, 0) / durations.length);
}

/** 有主要睡眠紀錄的不同日期數(同一天多筆主要睡眠理論上不會發生,但保險起見仍去重) */
export function daysWithMainSleep(entries: SleepEntry[]): number {
  return new Set(entries.filter(isMainSleep).map((e) => e.date)).size;
}

/**
 * 平均睡眠品質只計入「有填品質」的主要睡眠(品質是選填欄位)。
 * 沒有任何一筆填過品質時回傳 null,呼叫端據此決定要不要顯示這個數值,不硬擠出一個 0 分。
 */
export function averageMainSleepQuality(entries: SleepEntry[]): number | null {
  const qualities = entries
    .filter(isMainSleep)
    .map((e) => e.quality)
    .filter((q): q is 1 | 2 | 3 | 4 | 5 => q != null);
  if (qualities.length === 0) return null;
  return Math.round((qualities.reduce((a, b) => a + b, 0) / qualities.length) * 10) / 10;
}
