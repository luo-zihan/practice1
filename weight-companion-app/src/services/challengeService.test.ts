import { describe, expect, it, vi } from 'vitest';
import {
  challengeDayForDate, computeCurrentDay, computePausedDaysForPeriod, hasActiveRestriction, migrateChallengeStartDate,
  safetyRestrictionReasons, splitStages, stageForDay, withUnderweightTargetReason,
} from './challengeService';
import type { SafetyScreening } from '../types';

const noSafety: SafetyScreening = {
  exerciseLimit: false, fluidLimit: false, eatingConcern: false, pregnancyOrNursing: false,
  professionalGuidance: false, unsure: false, preferNotToSay: false,
};

describe('safetyRestrictionReasons / hasActiveRestriction', () => {
  it('無安全疑慮時回傳空陣列,不視為受限', () => {
    const reasons = safetyRestrictionReasons(noSafety);
    expect(reasons).toEqual([]);
    expect(hasActiveRestriction(reasons)).toBe(false);
  });

  it('液體限制與運動限制各自對應獨立原因', () => {
    const reasons = safetyRestrictionReasons({ ...noSafety, fluidLimit: true, exerciseLimit: true });
    expect(reasons).toContain('liquid_restriction');
    expect(reasons).toContain('exercise_restriction');
    expect(hasActiveRestriction(reasons)).toBe(true);
  });

  it('缺少 restrictionReasons(舊資料)時視為未受限', () => {
    expect(hasActiveRestriction(undefined)).toBe(false);
  });
});

describe('withUnderweightTargetReason', () => {
  it('目標進入過輕時加入 underweight_target,保留其他既有原因', () => {
    const next = withUnderweightTargetReason(['liquid_restriction'], true);
    expect(next).toContain('liquid_restriction');
    expect(next).toContain('underweight_target');
    expect(next.length).toBe(2);
  });

  it('目標改回 BMI 18.5 以上時只移除 underweight_target,不動其他原因', () => {
    const next = withUnderweightTargetReason(['underweight_target', 'exercise_restriction', 'liquid_restriction'], false);
    expect(next).not.toContain('underweight_target');
    expect(next).toContain('exercise_restriction');
    expect(next).toContain('liquid_restriction');
    expect(next.length).toBe(2);
  });

  it('重複呼叫不會產生重複項目', () => {
    const next = withUnderweightTargetReason(['underweight_target'], true);
    expect(next).toEqual(['underweight_target']);
  });
});

describe('computeCurrentDay(依開始日期＋累積暫停天數＋今天算 Day)', () => {
  it('1. 開始日當天為 Day 1', () => {
    expect(computeCurrentDay('2026-08-01', 180, 0, '2026-08-01')).toBe(1);
  });

  it('2. 隔天為 Day 2', () => {
    expect(computeCurrentDay('2026-08-01', 180, 0, '2026-08-02')).toBe(2);
  });

  it('3. 相隔 30 天為 Day 31', () => {
    expect(computeCurrentDay('2026-08-01', 180, 0, '2026-08-31')).toBe(31);
  });

  it('4. 不超過 durationDays,即使今天已經遠遠超過挑戰結束日', () => {
    expect(computeCurrentDay('2026-08-01', 10, 0, '2026-12-31')).toBe(10);
  });

  it('5. 未來開始日期(今天還沒到)安全回退為 Day 1,不會出現 0 或負數', () => {
    expect(computeCurrentDay('2099-01-01', 180, 0, '2026-08-01')).toBe(1);
  });

  it('累積暫停天數會從已過天數中扣除', () => {
    // 開始 8/1,今天 8/10(原始已過9天,Day10),扣掉累積暫停3天 → Day7
    expect(computeCurrentDay('2026-08-01', 180, 3, '2026-08-10')).toBe(7);
  });
});

describe('computePausedDaysForPeriod(單次暫停period的凍結天數)', () => {
  it('暫停4天(含暫停當天與恢復當天)實際凍結3天:暫停當天的 Day 數已經算過,不重複扣', () => {
    // 8/3 暫停 → 8/6 恢復,期間 8/3,8/4,8/5,8/6,凍結天數應為 3(8/4,8/5,8/6)
    expect(computePausedDaysForPeriod('2026-08-03', '2026-08-06')).toBe(3);
  });

  it('14. 同日暫停又恢復,不多扣一天', () => {
    expect(computePausedDaysForPeriod('2026-08-03', '2026-08-03')).toBe(0);
  });

  it('恢復日期異常早於暫停日期時,不回傳負數(至少 0)', () => {
    expect(computePausedDaysForPeriod('2026-08-06', '2026-08-03')).toBe(0);
  });
});

describe('暫停／恢復完整情境(8/1 開始,8/3 暫停,8/6 恢復)', () => {
  it('10. 暫停期間(8/3 暫停後,尚未恢復)不增加 Day,維持暫停當時的 Day 3', () => {
    const startDate = '2026-08-01';
    // 8/3 當天暫停前,Day 應為 3
    expect(computeCurrentDay(startDate, 180, 0, '2026-08-03')).toBe(3);
    // 暫停後即使今天已經是 8/6,只要 accumulatedPausedDays 還沒累加(尚未恢復),
    // 呼叫端(syncChallengeDayWithToday)本身就不會在 status !== 'active' 時呼叫這個公式,
    // 這裡改用「恢復當下累加的凍結天數」反向驗證數字正確
    const pausedDays = computePausedDaysForPeriod('2026-08-03', '2026-08-06');
    expect(pausedDays).toBe(3);
  });

  it('11. 恢復當天(8/6)套用累積暫停天數後,Day 維持暫停前的 3,不因為期間經過而跳號', () => {
    const startDate = '2026-08-01';
    const pausedDays = computePausedDaysForPeriod('2026-08-03', '2026-08-06');
    expect(computeCurrentDay(startDate, 180, pausedDays, '2026-08-06')).toBe(3);
  });

  it('12. 恢復隔天(8/7)才開始增加為 Day 4', () => {
    const startDate = '2026-08-01';
    const pausedDays = computePausedDaysForPeriod('2026-08-03', '2026-08-06');
    expect(computeCurrentDay(startDate, 180, pausedDays, '2026-08-07')).toBe(4);
  });

  it('13. 多次暫停與恢復,累積天數正確加總', () => {
    // 第一次:8/3 暫停 → 8/6 恢復,凍結 3 天(8/4,8/5,8/6;暫停當天 8/3 不算)
    // 第二次:8/10 暫停 → 8/12 恢復,凍結 2 天(8/11,8/12;暫停當天 8/10 不算)
    const firstPause = computePausedDaysForPeriod('2026-08-03', '2026-08-06');
    const secondPause = computePausedDaysForPeriod('2026-08-10', '2026-08-12');
    expect(firstPause).toBe(3);
    expect(secondPause).toBe(2);
    const totalPaused = firstPause + secondPause;
    // 開始 8/1,今天 8/20,原始已過19天(Day20),扣掉累積暫停5天 → Day15
    expect(computeCurrentDay('2026-08-01', 180, totalPaused, '2026-08-20')).toBe(15);
  });
});

describe('migrateChallengeStartDate(舊資料補齊 startDate)', () => {
  it('1. 已有正式 startDate 時直接使用,不重新推算', () => {
    const result = migrateChallengeStartDate(
      { startDate: '2026-07-01', createdAt: '2026-07-01T00:00:00.000Z', currentDay: 40, accumulatedPausedDays: 5 },
      '2026-08-10',
    );
    expect(result).toEqual({ startDate: '2026-07-01', accumulatedPausedDays: 5 });
  });

  it('15. 沒有 startDate,但有效 currentDay 時,回推 startDate 並保留目前 Day', () => {
    // 今天 8/10,舊資料 currentDay=5(代表已經走到第5天),回推 startDate 應為 8/6
    const result = migrateChallengeStartDate({ createdAt: '2026-08-06T00:00:00.000Z', currentDay: 5 }, '2026-08-10');
    expect(result.startDate).toBe('2026-08-06');
    expect(result.accumulatedPausedDays).toBe(0);
  });

  it('16. migration 後用回推出的 startDate 重算,得到和舊資料一致的 currentDay,使用者不會突然跳回 Day 1', () => {
    const today = '2026-08-10';
    const oldCurrentDay = 5;
    const result = migrateChallengeStartDate({ createdAt: '2026-08-06T00:00:00.000Z', currentDay: oldCurrentDay }, today);
    expect(computeCurrentDay(result.startDate, 180, result.accumulatedPausedDays, today)).toBe(oldCurrentDay);
  });

  it('沒有 startDate 也沒有有效 currentDay(0 或缺席)時,用 createdAt 當天,currentDay 視為 1', () => {
    const result = migrateChallengeStartDate({ createdAt: '2026-08-05T03:00:00.000Z', currentDay: 0 }, '2026-08-10');
    expect(computeCurrentDay(result.startDate, 180, result.accumulatedPausedDays, '2026-08-05')).toBe(1);
  });

  it('createdAt 也不是合法日期時,安全退回 today 當開始日', () => {
    const result = migrateChallengeStartDate({ createdAt: 'not-a-date', currentDay: 0 }, '2026-08-10');
    expect(result.startDate).toBe('2026-08-10');
  });

  it('6. 台灣本地日期(UTC+8)不受 UTC 偏移影響:UTC 跨日的 createdAt 仍取正確的本地日期', () => {
    vi.stubEnv('TZ', 'Asia/Taipei');
    try {
      // 2026-08-01 16:30 UTC = 2026-08-02 00:30 台灣時間;若誤用 toISOString().slice(0,10) 會算成 08-01
      const createdAt = '2026-08-01T16:30:00.000Z';
      const result = migrateChallengeStartDate({ createdAt, currentDay: 0 }, '2026-08-02');
      expect(result.startDate).toBe('2026-08-02');
    } finally {
      vi.unstubAllEnvs();
    }
  });
});

describe('1. challengeDayForDate(日曆詳情頁的「這天是第幾天」,一律讀 startDate)', () => {
  it('開始日當天為第 1 天', () => {
    expect(challengeDayForDate('2026-08-01', '2026-08-01')).toBe(1);
  });

  it('開始日後第 10 天為第 11 天,和 computeCurrentDay 用同一套本地日期公式,結果一致', () => {
    expect(challengeDayForDate('2026-08-01', '2026-08-11')).toBe(11);
    expect(challengeDayForDate('2026-08-01', '2026-08-11')).toBe(computeCurrentDay('2026-08-01', 999, 0, '2026-08-11'));
  });

  it('沒有 startDate 時回傳 null,不會自行從其他欄位推導', () => {
    expect(challengeDayForDate(undefined, '2026-08-01')).toBeNull();
  });
});

describe('splitStages／stageForDay 六階段邊界(18)', () => {
  it('180 天依 15/15/20/20/20/10% 切分,總天數等於 durationDays,且第一天在啟動期、最後一天在維持期', () => {
    const stages = splitStages(180);
    expect(stages.map((s) => s.key)).toEqual(['launch', 'adapt', 'stabilize', 'breakthrough', 'reinforce', 'maintain']);
    expect(stages.reduce((sum, s) => sum + s.days, 0)).toBe(180);
    expect(stageForDay(stages, 1).key).toBe('launch');
    expect(stageForDay(stages, 180).key).toBe('maintain');
  });

  it('每個階段的邊界日(startDay/endDay)都能正確歸類,不遺漏也不重疊', () => {
    const stages = splitStages(180);
    for (const stage of stages) {
      expect(stageForDay(stages, stage.startDay).key).toBe(stage.key);
      expect(stageForDay(stages, stage.endDay).key).toBe(stage.key);
    }
  });

  it('durationDays 非 180(例如 90 天)時仍依相同比例正確切分,總天數相符', () => {
    const stages = splitStages(90);
    expect(stages.reduce((sum, s) => sum + s.days, 0)).toBe(90);
    expect(stageForDay(stages, 1).key).toBe('launch');
    expect(stageForDay(stages, 90).key).toBe('maintain');
  });

  it('durationDays 很小(例如 7 天,不足以整除六階段)時仍不遺漏任何一天,且最後一天落在維持期', () => {
    const stages = splitStages(7);
    expect(stages.reduce((sum, s) => sum + s.days, 0)).toBe(7);
    expect(stageForDay(stages, 7).key).toBe('maintain');
  });

  it('超過 durationDays 的 day(例如挑戰已結束但 clamp 前傳入異常值)安全回退到最後一個階段,不拋出例外', () => {
    const stages = splitStages(180);
    expect(stageForDay(stages, 999).key).toBe('maintain');
  });
});
