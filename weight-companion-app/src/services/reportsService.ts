import type { Challenge, WeeklyReviewRecord } from '../types';
import { addDays } from './dateUtil';

export type WeeklyReportState = 'completed' | 'pending' | 'missed' | 'notReached';

/**
 * 判斷第 weekNum 週的週報狀態。優先看是否已有該週的 WeeklyReviewRecord(已完成→可查看);
 * 沒有的話再依「目前挑戰日換算出的週數」判斷是尚未到達、正在進行中(待完成)、還是已經錯過。
 */
export function weeklyReportState(weekNum: number, challenge: Challenge | null, weeklyReviews: WeeklyReviewRecord[]): WeeklyReportState {
  const weekKey = `W${weekNum}`;
  if (weeklyReviews.some((r) => r.weekKey === weekKey)) return 'completed';
  if (!challenge) return 'notReached';
  const currentWeekNum = Math.ceil(challenge.currentDay / 7);
  if (weekNum === currentWeekNum) return 'pending';
  if (weekNum < currentWeekNum) return 'missed';
  return 'notReached';
}

/**
 * 第 weekNum 週對應的日期範圍文字。一律讀已正規化的 challenge.startDate(本地日期,YYYY-MM-DD),
 * 不接受 createdAt 之類的 ISO 時刻字串,也不在這裡做任何切字串/時區轉換。
 */
export function formatWeekRange(startDate: string | undefined, weekNum: number): string {
  if (!startDate) return '';
  const from = addDays(startDate, (weekNum - 1) * 7);
  const to = addDays(startDate, weekNum * 7 - 1);
  return `${from} ~ ${to}`;
}

export type FinalReportState = 'completed' | 'notReached';

export function finalReportState(challenge: Challenge | null): FinalReportState {
  return challenge?.status === 'completed' ? 'completed' : 'notReached';
}
