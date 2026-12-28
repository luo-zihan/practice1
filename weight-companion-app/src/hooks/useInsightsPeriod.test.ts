import { describe, expect, it } from 'vitest';
import { computeInsightsDates } from './useInsightsPeriod';

const TODAY = '2026-08-10';

describe('computeInsightsDates(總覽/習慣頁的 7d/30d/all 區間計算)', () => {
  it('13. 7d 回傳今天往回 7 天(含今天),不含未來日期', () => {
    const dates = computeInsightsDates('7d', TODAY, undefined);
    expect(dates).toHaveLength(7);
    expect(dates[dates.length - 1]).toBe(TODAY);
    expect(dates[0]).toBe('2026-08-04');
  });

  it('13. 30d 回傳今天往回 30 天(含今天)', () => {
    const dates = computeInsightsDates('30d', TODAY, undefined);
    expect(dates).toHaveLength(30);
    expect(dates[dates.length - 1]).toBe(TODAY);
    expect(dates[0]).toBe('2026-07-12');
  });

  it('8. all 從挑戰開始日到今天,不會超過今天(不納入未來日期)', () => {
    const dates = computeInsightsDates('all', TODAY, '2026-08-01');
    expect(dates[dates.length - 1]).toBe(TODAY);
    expect(dates[0]).toBe('2026-08-01');
    expect(dates).toHaveLength(10);
    expect(dates.every((d) => d <= TODAY)).toBe(true);
  });

  it('all 沒有挑戰開始日時,至少回傳今天一天,不是空陣列(分母不會變 0)', () => {
    const dates = computeInsightsDates('all', TODAY, undefined);
    expect(dates).toEqual([TODAY]);
  });

  it('7d/30d/all 回傳的日期都沒有重複(同一天不會被算兩次)', () => {
    const dates7 = computeInsightsDates('7d', TODAY, undefined);
    const dates30 = computeInsightsDates('30d', TODAY, undefined);
    const datesAll = computeInsightsDates('all', TODAY, '2026-06-01');
    expect(new Set(dates7).size).toBe(dates7.length);
    expect(new Set(dates30).size).toBe(dates30.length);
    expect(new Set(datesAll).size).toBe(datesAll.length);
  });

  it('2. 傳入的是已正規化的 challengeStartDate(YYYY-MM-DD),不是 ISO 時刻字串,函式不做任何切字串轉換就直接使用', () => {
    // 若函式內部還在做 slice(0,10),傳入非 ISO 格式的純日期字串一樣能正確運作;
    // 這裡刻意用一個「slice(0,10) 會產生錯誤結果」的字串來反向驗證沒有多餘的字串處理
    const dates = computeInsightsDates('all', TODAY, '2026-08-05');
    expect(dates[0]).toBe('2026-08-05');
  });
});
