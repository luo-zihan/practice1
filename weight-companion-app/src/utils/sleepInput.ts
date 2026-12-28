import type { SleepEntry, SleepType } from '../types';

const MINUTES_PER_HOUR = 60;
const MAX_PLAUSIBLE_MINUTES = 24 * MINUTES_PER_HOUR;

/**
 * 計算睡眠時長(分鐘)。入睡/起床時間一律用 datetime-local 字串(無時區後綴)建構,
 * new Date() 會依本地時區解析,不會有 UTC 轉換造成日期錯位的問題。
 * 起床必須晚於入睡、時長必須 > 0,任何 NaN/Infinity/負數/非有限值一律回傳 null,不回傳非法數字。
 */
export function computeDurationMinutes(sleepAtIso: string, wakeAtIso: string): number | null {
  const sleepMs = new Date(sleepAtIso).getTime();
  const wakeMs = new Date(wakeAtIso).getTime();
  if (!Number.isFinite(sleepMs) || !Number.isFinite(wakeMs)) return null;
  const diffMinutes = Math.round((wakeMs - sleepMs) / 60000);
  return Number.isFinite(diffMinutes) && diffMinutes > 0 ? diffMinutes : null;
}

/** 把分鐘數拆成「X 小時 Y 分鐘」顯示用的兩個整數 */
export function splitDurationLabel(totalMinutes: number): { hours: number; minutes: number } {
  return { hours: Math.floor(totalMinutes / MINUTES_PER_HOUR), minutes: totalMinutes % MINUTES_PER_HOUR };
}

/** 單次睡眠超過 24 小時視為不太合理,存檔前需要使用者額外確認,而不是直接擋掉(比照身高體重超出常見範圍的既有確認流程) */
export function isDurationImplausible(totalMinutes: number): boolean {
  return totalMinutes > MAX_PLAUSIBLE_MINUTES;
}

/**
 * 找出同一個起床日期、同樣是主要睡眠、且不是自己(編輯中的那筆)的既有紀錄。
 * 只有要新增/改成「主要睡眠」時才需要檢查,小睡本來就可以有多筆,不受這條規則限制。
 */
export function findConflictingMainSleep(
  entries: SleepEntry[],
  date: string,
  sleepType: SleepType,
  excludeId?: string
): SleepEntry | undefined {
  if (sleepType !== 'main') return undefined;
  return entries.find((e) => e.date === date && (e.sleepType ?? 'main') === 'main' && e.id !== excludeId);
}

/** 把 ISO 時間字串轉回 <input type="datetime-local"> 用的本地時間字串,供編輯既有紀錄時回填欄位 */
export function toDateTimeLocalString(iso: string): string {
  const d = new Date(iso);
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}
