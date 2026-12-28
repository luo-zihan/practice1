import { describe, expect, it, vi } from 'vitest';
import { challengeDayForDate, migrateChallengeStartDate } from './challengeService';
import { formatWeekRange } from './reportsService';
import { computeInsightsDates } from '../hooks/useInsightsPeriod';

/**
 * 驗證日曆詳情頁(challengeDayForDate)、分析頁 7d/30d/all 區間(computeInsightsDates)、
 * 週報頁(formatWeekRange)三處在拿到同一個 migration 補齊出來的 startDate 後,
 * 算出彼此一致的結果——不是三個頁面各自用不同方式從 createdAt 推導出可能不一致的開始日期。
 */
describe('4／5. 舊資料 migration 後,Calendar／Insights／Reports 三處讀到同一個 startDate', () => {
  it('台灣午夜附近的 createdAt(UTC 跨日)migration 後,三個頁面用的 startDate 完全一致,不受 UTC 偏移影響', () => {
    vi.stubEnv('TZ', 'Asia/Taipei');
    try {
      // 2026-08-01 23:30 台灣時間建立挑戰 = 2026-08-01 15:30 UTC;若誤用 UTC 切字串仍是同一天,
      // 換一個真正會跨日的時間點更能反映風險:2026-08-02 00:30 台灣時間 = 2026-08-01 16:30 UTC
      const createdAt = '2026-08-01T16:30:00.000Z'; // 台灣本地時間其實是 2026-08-02 00:30
      const migrated = migrateChallengeStartDate({ createdAt, currentDay: 0 }, '2026-08-10');
      const startDate = migrated.startDate;

      // 若誤用 createdAt.slice(0,10)/toISOString().slice(0,10),這裡會變成錯誤的 '2026-08-01'
      expect(startDate).toBe('2026-08-02');

      // 日曆詳情頁:開始當天應該顯示第 1 天
      expect(challengeDayForDate(startDate, startDate)).toBe(1);
      // 分析頁 all 區間:第一天應該就是 startDate,不是 UTC 偏移後的前一天
      const dates = computeInsightsDates('all', '2026-08-10', startDate);
      expect(dates[0]).toBe(startDate);
      // 週報頁第 1 週範圍應該從 startDate 開始,不是前一天
      expect(formatWeekRange(startDate, 1)).toBe(`${startDate} ~ 2026-08-08`);
    } finally {
      vi.unstubAllEnvs();
    }
  });

  it('已有正式 startDate 的資料,三處直接共用同一個值,不需要各自再推導', () => {
    const migrated = migrateChallengeStartDate(
      { startDate: '2026-07-01', createdAt: '2026-07-01T00:00:00.000Z', currentDay: 40 },
      '2026-08-10',
    );
    const startDate = migrated.startDate;
    expect(startDate).toBe('2026-07-01');

    expect(challengeDayForDate(startDate, '2026-07-10')).toBe(10);
    expect(computeInsightsDates('all', '2026-07-10', startDate)[0]).toBe('2026-07-01');
    expect(formatWeekRange(startDate, 1)).toBe('2026-07-01 ~ 2026-07-07');
  });
});
