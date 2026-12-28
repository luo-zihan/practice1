import { describe, expect, it } from 'vitest';
import { finalReportState, formatWeekRange, weeklyReportState } from './reportsService';
import { splitStages } from './challengeService';
import type { Challenge, SafetyScreening, WeeklyReviewRecord } from '../types';

const safety: SafetyScreening = {
  exerciseLimit: false, fluidLimit: false, eatingConcern: false, pregnancyOrNursing: false,
  professionalGuidance: false, unsure: false, preferNotToSay: false,
};

function makeChallenge(overrides: Partial<Challenge> = {}): Challenge {
  return {
    id: 'c1',
    status: 'active',
    createdAt: '2026-01-01T00:00:00.000Z',
    durationDays: 90,
    goalType: 'habit',
    setupMode: 'quick',
    difficulty: 'normal',
    catTone: 'gentle',
    stages: splitStages(90),
    currentDay: 1,
    restrictionReasons: [],
    safety,
    ...overrides,
  };
}

describe('weeklyReportState', () => {
  it('已有該週的 WeeklyReviewRecord 時一律回傳 completed,不管目前是第幾天', () => {
    const reviews: WeeklyReviewRecord[] = [{ weekKey: 'W1', completedAt: '2026-01-08T00:00:00.000Z', reflection: '', focusNext: '', difficultyChoice: 'maintain', rewardClaimed: true }];
    const challenge = makeChallenge({ currentDay: 20 });
    expect(weeklyReportState(1, challenge, reviews)).toBe('completed');
  });

  it('沒有挑戰時一律回傳 notReached', () => {
    expect(weeklyReportState(1, null, [])).toBe('notReached');
  });

  it('目前正處於這一週且尚未完成回顧時回傳 pending', () => {
    const challenge = makeChallenge({ currentDay: 10 }); // 第10天 -> 第2週
    expect(weeklyReportState(2, challenge, [])).toBe('pending');
  });

  it('已經過了這一週但沒有留下回顧紀錄時回傳 missed', () => {
    const challenge = makeChallenge({ currentDay: 20 }); // 第20天 -> 第3週,第1週已經過去
    expect(weeklyReportState(1, challenge, [])).toBe('missed');
  });

  it('還沒到那一週時回傳 notReached', () => {
    const challenge = makeChallenge({ currentDay: 3 }); // 第1週進行中
    expect(weeklyReportState(2, challenge, [])).toBe('notReached');
  });
});

describe('3. formatWeekRange(週報頁的週次日期範圍,一律讀 startDate)', () => {
  it('第 1 週是開始日起算的 7 天', () => {
    expect(formatWeekRange('2026-08-01', 1)).toBe('2026-08-01 ~ 2026-08-07');
  });

  it('第 2 週接續第 1 週,不重疊不留空', () => {
    expect(formatWeekRange('2026-08-01', 2)).toBe('2026-08-08 ~ 2026-08-14');
  });

  it('沒有 startDate 時回傳空字串,不拋出例外', () => {
    expect(formatWeekRange(undefined, 1)).toBe('');
  });
});

describe('finalReportState', () => {
  it('挑戰狀態為 completed 時才算完成,可點擊查看', () => {
    expect(finalReportState(makeChallenge({ status: 'completed' }))).toBe('completed');
  });

  it('挑戰進行中、暫停或不存在時都算未到達', () => {
    expect(finalReportState(makeChallenge({ status: 'active' }))).toBe('notReached');
    expect(finalReportState(makeChallenge({ status: 'paused' }))).toBe('notReached');
    expect(finalReportState(null)).toBe('notReached');
  });
});
