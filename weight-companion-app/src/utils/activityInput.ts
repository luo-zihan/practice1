/**
 * 活動紀錄表單的輸入驗證,集中放這裡讓表單與測試共用同一套規則,不在元件裡各自重算。
 */

/** 分鐘數必須是大於 0 的有限數,擋掉空字串／NaN／Infinity／負數 */
export function isValidMinutes(raw: string): boolean {
  const n = Number(raw);
  return raw.trim() !== '' && Number.isFinite(n) && n > 0;
}

/** 步數/距離/熱量都是選填,空字串一律視為未填(undefined);有填的話必須是有限的非負數,否則視同未填,不擋儲存 */
export function parseOptionalNonNegative(raw: string): number | undefined {
  if (raw.trim() === '') return undefined;
  const n = Number(raw);
  return Number.isFinite(n) && n >= 0 ? n : undefined;
}
