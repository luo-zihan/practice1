export function toDateStr(d: Date): string {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

export function todayStr(): string {
  return toDateStr(new Date());
}

// ---------------------------------------------------------------------------
// 表單日期／時間輸入預設值:一律用這三個集中函式產生,不得在頁面內另外用
// toISOString().slice(...)取值——toISOString() 回傳的是 UTC 時間,台灣(UTC+8)
// 在案例上會整整差 8 小時(例如本地 23:35 會被切成 "15:35")。這裡一律用
// Date 的本地 getter(getFullYear/getMonth/getDate/getHours/getMinutes),
// 不手動加減 8 小時(那種寫法在非台灣時區的裝置上會算錯,且無法對應日光節約時間)。
// ---------------------------------------------------------------------------

/** <input type="date"> 預設值(本地日期,YYYY-MM-DD),語意上等同 toDateStr,只是命名對齊表單使用情境 */
export function formatLocalDateInputValue(d: Date = new Date()): string {
  return toDateStr(d);
}

/** <input type="time"> 預設值(本地時分,HH:mm) */
export function formatLocalTimeInputValue(d: Date = new Date()): string {
  const h = String(d.getHours()).padStart(2, '0');
  const m = String(d.getMinutes()).padStart(2, '0');
  return `${h}:${m}`;
}

/** <input type="datetime-local"> 預設值(本地日期+時分,YYYY-MM-DDTHH:mm) */
export function formatLocalDateTimeInputValue(d: Date = new Date()): string {
  return `${formatLocalDateInputValue(d)}T${formatLocalTimeInputValue(d)}`;
}

export function offsetDateStr(daysFromToday: number, base = new Date()): string {
  const d = new Date(base);
  d.setDate(d.getDate() + daysFromToday);
  return toDateStr(d);
}

export function diffDaysInclusive(startISO: string, endISO: string): number {
  const start = new Date(startISO + 'T00:00:00');
  const end = new Date(endISO + 'T00:00:00');
  return Math.round((end.getTime() - start.getTime()) / 86400000) + 1;
}

export function addDays(dateStr: string, days: number): string {
  const d = new Date(dateStr + 'T00:00:00');
  d.setDate(d.getDate() + days);
  return toDateStr(d);
}

export function isWithinHours(fromISO: string, hours: number): boolean {
  const diff = Date.now() - new Date(fromISO).getTime();
  return diff <= hours * 3600 * 1000;
}

export type DateEditState = 'future' | 'editable' | 'locked';

/** 依「48小時內可修改,超過則鎖定」的設計規則判斷某日期的假狀態 */
export function getDateEditState(dateStr: string): DateEditState {
  const ageMs = Date.now() - new Date(dateStr + 'T00:00:00').getTime();
  if (ageMs < 0) return 'future';
  return ageMs <= 48 * 3600 * 1000 ? 'editable' : 'locked';
}

export function weekKeyForDate(d: Date): string {
  const target = new Date(d.valueOf());
  const dayNr = (d.getDay() + 6) % 7;
  target.setDate(target.getDate() - dayNr + 3);
  const firstThursday = new Date(target.getFullYear(), 0, 4);
  const diff = target.getTime() - firstThursday.getTime();
  const week = 1 + Math.round(diff / (7 * 86400000));
  return `${target.getFullYear()}-W${String(week).padStart(2, '0')}`;
}
