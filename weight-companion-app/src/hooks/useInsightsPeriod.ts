import { useState } from 'react';
import { addDays, diffDaysInclusive, offsetDateStr, todayStr } from '../services/dateUtil';

export type InsightsPeriod = '7d' | '30d' | 'all';

/**
 * 依選擇的區間回傳該區間內每一天的日期字串清單,純函式版本(供測試直接驗證,不需要掛載 React)。
 * 7d/30d 一律是「今天往回算」的固定滾動區間,offset 只會是 0 或負數,不會落到未來日期;
 * all 則是挑戰開始日到今天(至少 1 天),同樣不會超過今天。
 *
 * challengeStartDate 必須是已經正規化的本地日期字串(YYYY-MM-DD,即 challenge.startDate),
 * 不接受 ISO 時刻字串,這裡不做任何切字串/時區轉換 —— 轉換一律交給 challengeService 的
 * migrateChallengeStartDate()/challengeStore.syncChallengeDayWithToday(),避免各頁面各自用
 * createdAt 推導出不一致、甚至跨日偏移的開始日期。
 */
export function computeInsightsDates(period: InsightsPeriod, todayDate: string, challengeStartDate?: string): string[] {
  const base = new Date(`${todayDate}T00:00:00`);
  if (period === '7d') {
    return Array.from({ length: 7 }, (_, i) => offsetDateStr(-6 + i, base));
  }
  if (period === '30d') {
    return Array.from({ length: 30 }, (_, i) => offsetDateStr(-29 + i, base));
  }
  const startDate = challengeStartDate ?? todayDate;
  const days = Math.max(1, diffDaysInclusive(startDate, todayDate));
  return Array.from({ length: days }, (_, i) => addDays(startDate, i));
}

/** 依選擇的區間回傳該區間內每一天的日期字串清單(供分析頁彙總真實紀錄用) */
export function useInsightsPeriod(challengeStartDate?: string) {
  const [period, setPeriod] = useState<InsightsPeriod>('7d');
  const dates = computeInsightsDates(period, todayStr(), challengeStartDate);
  return { period, setPeriod, dates };
}
