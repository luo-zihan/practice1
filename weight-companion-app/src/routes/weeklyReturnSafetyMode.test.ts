import { beforeEach, describe, expect, it } from 'vitest';
import { useChallengeStore } from '../stores/challengeStore';
import { useRecordStore } from '../stores/recordStore';
import { useUserStore } from '../stores/userStore';
import { useTaskStore } from '../stores/taskStore';
import { createChallenge, hasActiveRestriction } from '../services/challengeService';
import { generateDailyTasks, isAllowed, type TaskGenContext } from '../services/taskService';
import { latestWeightKg } from '../services/unitUtil';
import { isRestrictedRecommendationMode } from '../utils/bmi';
import type { SafetyScreening, TaskTemplate } from '../types';

/**
 * WeeklyPlanPage／WeeklyReviewPage／ReturnPage 三頁都沒有獨立的邏輯模組可以 import——
 * generateDailyTasks 的呼叫是直接寫在頁面元件裡,而專案沒有元件渲染測試工具(無 RTL)。
 * 這裡改用「和頁面完全相同的 store 讀取方式 + 完全相同的判定組合」來驗證三頁的接線是否正確,
 * 等同在不 render JSX 的前提下,重現三頁 confirm/preview 那幾行程式碼的真實行為。
 */

const NO_SAFETY: SafetyScreening = {
  exerciseLimit: false, fluidLimit: false, eatingConcern: false, pregnancyOrNursing: false,
  professionalGuidance: false, unsure: false, preferNotToSay: false,
};

const HEIGHT_160 = 160;
const weightForBmi = (bmi: number) => bmi * 1.6 * 1.6;

function seedChallenge(restrictionReasons: ReturnType<typeof createChallenge>['restrictionReasons'] = []) {
  const challenge = createChallenge({
    durationDays: 90, goalType: 'weight', targetWeightKg: 55, startWeightKg: 60,
    setupMode: 'quick', difficulty: 'normal', catTone: 'gentle', safety: NO_SAFETY,
  });
  challenge.restrictionReasons = restrictionReasons;
  useChallengeStore.getState().setChallenge(challenge);
  return challenge;
}

/** 三頁共用的計算方式:heightCm 來自 userStore,currentWeightKg 來自 recordStore 的 latestWeightKg() */
function pageRestrictedMode() {
  const heightCm = useUserStore.getState().heightCm;
  const currentWeightKg = latestWeightKg(useRecordStore.getState().weightEntries);
  const challenge = useChallengeStore.getState().challenge!;
  return isRestrictedRecommendationMode({
    heightCm, currentWeightKg, hasStoredRestriction: hasActiveRestriction(challenge.restrictionReasons),
  });
}

function unsafeTemplate(): TaskTemplate {
  return {
    taskCode: 'unsafe_rapid_loss', category: 'food', roleOptions: ['main'], difficulty: 'easy',
    estimatedMinutes: 1, completionType: 'action', completionTarget: 1, rewards: { dreamToken: 1 },
    safetyTags: ['excludeIfRestrictedMode'], compatibleGoals: ['weight', 'habit', 'both'],
    titleKey: 'task.unsafe.title', descriptionKey: 'task.unsafe.desc',
  };
}

beforeEach(() => {
  useChallengeStore.getState().resetAll();
  useRecordStore.getState().resetAll();
  useUserStore.getState().resetAll();
  useTaskStore.getState().resetAll();
});

describe('測試1:WeeklyPlanPage——目前 BMI 18.4、目標正常時使用 restrictedMode', () => {
  it('preview 任務清單套用的 restrictedMode 為 true,且會過濾被安全模式排除的任務', () => {
    seedChallenge([]); // 目標正常,沒有既有限制
    useUserStore.getState().setHeightCm(HEIGHT_160);
    useRecordStore.getState().addWeight({ date: '2026-08-01', time: '08:00', weightKg: weightForBmi(18.4), context: 'morning', isOutlierConfirmed: true });

    const restrictedMode = pageRestrictedMode();
    expect(restrictedMode).toBe(true);
    expect(isAllowed(unsafeTemplate(), makeCtx(restrictedMode))).toBe(false);
  });
});

describe('測試2:WeeklyReviewPage——重新生成(送出週回顧後)任務時套用目前 BMI 判定', () => {
  it('claimWeeklyReview 後,下一次任務預覽仍依當下目前 BMI 決定 restrictedMode', () => {
    seedChallenge([]);
    useUserStore.getState().setHeightCm(HEIGHT_160);
    useRecordStore.getState().addWeight({ date: '2026-08-01', time: '08:00', weightKg: weightForBmi(17), context: 'morning', isOutlierConfirmed: true });

    const beforeSave = pageRestrictedMode();
    expect(beforeSave).toBe(true);

    const weekKey = useChallengeStore.getState().currentWeekKey();
    useChallengeStore.getState().claimWeeklyReview(weekKey, 'reflection', 'focus', 'maintain');

    // 送出週回顧不應該重置或蓋掉目前體重過輕這個判定
    const afterSave = pageRestrictedMode();
    expect(afterSave).toBe(true);
    expect(isAllowed(unsafeTemplate(), makeCtx(afterSave))).toBe(false);
    // 未來任務預覽本身仍能正常產生(不會因為安全模式而整批清空)
    const tasks = generateDailyTasks({ date: '2026-08-02', dayType: 'normal', goalType: 'weight', safety: NO_SAFETY, restrictedMode: afterSave });
    expect(tasks.length).toBeGreaterThan(0);
  });
});

describe('測試3:ReturnPage——回歸任務生成時套用目前 BMI 判定', () => {
  it('回歸任務(dayType return)套用的 restrictedMode,和 HomePage 使用同一顆集中函式計算結果一致', () => {
    seedChallenge([]);
    useUserStore.getState().setHeightCm(HEIGHT_160);
    useRecordStore.getState().addWeight({ date: '2026-08-01', time: '08:00', weightKg: weightForBmi(18), context: 'morning', isOutlierConfirmed: true });

    const restrictedMode = pageRestrictedMode();
    expect(restrictedMode).toBe(true);

    const tasks = generateDailyTasks({ date: '2026-08-01', dayType: 'return', goalType: 'weight', safety: NO_SAFETY, restrictedMode });
    // return 型任務池目前沒有標記 excludeIfRestrictedMode 的任務,驗證安全模式不會誤擋既有 return 任務
    expect(tasks.length).toBeGreaterThan(0);
  });
});

describe('測試4:目前 BMI 18.5、且無其他限制時,三頁都不啟動 restrictedMode', () => {
  it('BMI 剛好 18.5 屬 normal_or_above,不觸發安全模式', () => {
    seedChallenge([]);
    useUserStore.getState().setHeightCm(HEIGHT_160);
    useRecordStore.getState().addWeight({ date: '2026-08-01', time: '08:00', weightKg: weightForBmi(18.5), context: 'morning', isOutlierConfirmed: true });

    expect(pageRestrictedMode()).toBe(false);
  });
});

describe('測試5:目前 BMI 正常,但已有既有 restrictionReasons 時仍啟動', () => {
  it('目標過輕(underweight_target)這類既有限制,和目前 BMI 無關時仍要生效', () => {
    seedChallenge(['underweight_target']);
    useUserStore.getState().setHeightCm(HEIGHT_160);
    useRecordStore.getState().addWeight({ date: '2026-08-01', time: '08:00', weightKg: weightForBmi(22), context: 'morning', isOutlierConfirmed: true });

    expect(pageRestrictedMode()).toBe(true);
  });

  it('安全篩選高風險(液體限制)這類既有限制,和目前 BMI 無關時仍要生效', () => {
    seedChallenge(['liquid_restriction']);
    useUserStore.getState().setHeightCm(HEIGHT_160);
    useRecordStore.getState().addWeight({ date: '2026-08-01', time: '08:00', weightKg: weightForBmi(22), context: 'morning', isOutlierConfirmed: true });

    expect(pageRestrictedMode()).toBe(true);
  });
});

describe('測試6:缺少身高或目前體重時不報錯,沿用集中函式的安全 fallback', () => {
  it('沒有身高、沒有任何體重紀錄時,restrictedMode 安全地為 false,不是 NaN 或例外', () => {
    seedChallenge([]);
    // 不設定 heightCm,不新增任何 weightEntries
    expect(() => pageRestrictedMode()).not.toThrow();
    const restrictedMode = pageRestrictedMode();
    expect(restrictedMode).toBe(false);
    expect(Number.isNaN(restrictedMode as unknown as number)).toBe(false);
  });

  it('有身高但沒有任何體重紀錄時,同樣不誤判為過輕', () => {
    seedChallenge([]);
    useUserStore.getState().setHeightCm(HEIGHT_160);
    expect(pageRestrictedMode()).toBe(false);
  });
});

describe('測試7:純歷史回顧資料不因新判定被改寫', () => {
  it('目前體重過輕不會改寫已送出的週回顧紀錄內容', () => {
    seedChallenge([]);
    const weekKey = useChallengeStore.getState().currentWeekKey();
    useChallengeStore.getState().claimWeeklyReview(weekKey, '這週還不錯', '下週想睡更多', 'lower');
    const savedBefore = useChallengeStore.getState().weeklyReviews.find((w) => w.weekKey === weekKey);
    expect(savedBefore).toBeDefined();

    // 事後才把目前體重改成過輕,不應該回頭修改已存的週回顧紀錄
    useUserStore.getState().setHeightCm(HEIGHT_160);
    useRecordStore.getState().addWeight({ date: '2026-08-01', time: '08:00', weightKg: weightForBmi(17), context: 'morning', isOutlierConfirmed: true });
    expect(pageRestrictedMode()).toBe(true);

    const savedAfter = useChallengeStore.getState().weeklyReviews.find((w) => w.weekKey === weekKey);
    expect(savedAfter).toEqual(savedBefore);
  });

  it('過去 7 天的 dayStatus 統計資料不受目前 BMI 判定影響', () => {
    seedChallenge([]);
    useTaskStore.setState({ dayStatus: { '2026-07-30': 'full', '2026-07-31': 'basic' } });
    const before = { ...useTaskStore.getState().dayStatus };

    useUserStore.getState().setHeightCm(HEIGHT_160);
    useRecordStore.getState().addWeight({ date: '2026-08-01', time: '08:00', weightKg: weightForBmi(16), context: 'morning', isOutlierConfirmed: true });
    pageRestrictedMode();

    expect(useTaskStore.getState().dayStatus).toEqual(before);
  });
});

function makeCtx(restrictedMode: boolean): TaskGenContext {
  return { date: '2026-08-01', dayType: 'normal', goalType: 'weight', safety: NO_SAFETY, restrictedMode };
}
