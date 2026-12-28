import { describe, expect, it } from 'vitest';
import {
  computeTaskProgress, isAllowed, resolveCompletionTarget, type DayMetrics, type TaskGenContext,
} from './taskService';
import { TASK_TEMPLATES } from '../data/taskTemplates';
import type { SafetyScreening, TaskTemplate } from '../types';
import { isRestrictedRecommendationMode } from '../utils/bmi';

const HEIGHT_160 = 160;

const NO_SAFETY: SafetyScreening = {
  exerciseLimit: false, fluidLimit: false, eatingConcern: false, pregnancyOrNursing: false,
  professionalGuidance: false, unsure: false, preferNotToSay: false,
};

function makeCtx(overrides: Partial<TaskGenContext> = {}): TaskGenContext {
  return {
    date: '2026-08-01', dayType: 'normal', goalType: 'weight', safety: NO_SAFETY, restrictedMode: false, ...overrides,
  };
}

function makeTemplate(overrides: Partial<TaskTemplate> = {}): TaskTemplate {
  return {
    taskCode: 'test_task', category: 'food', roleOptions: ['main'], difficulty: 'easy',
    estimatedMinutes: 1, completionType: 'action', completionTarget: 1, rewards: { dreamToken: 1 },
    safetyTags: [], compatibleGoals: ['weight', 'habit', 'both'],
    titleKey: 'task.test.title', descriptionKey: 'task.test.desc',
    ...overrides,
  };
}

function metricsWithWater(totalMl: number, entryCount = 1): DayMetrics {
  return {
    food: { mealCount: 0, drinkCount: 0, fullnessCount: 0 },
    water: { entryCount, totalMl },
    activity: { sessionCount3: 0, sessionCount5: 0, sessionCount10: 0, minutesTotal: 0 },
    sleep: { loggedCount: 0, mainDurationMinutes: null },
    mood: { loggedCount: 0 },
    weight: { loggedCount: 0 },
    anyRecordCount: entryCount,
  };
}

function metricsWithActivity(activity: Partial<DayMetrics['activity']>): DayMetrics {
  return {
    food: { mealCount: 0, drinkCount: 0, fullnessCount: 0 },
    water: { entryCount: 0, totalMl: 0 },
    activity: { sessionCount3: 0, sessionCount5: 0, sessionCount10: 0, minutesTotal: 0, ...activity },
    sleep: { loggedCount: 0, mainDurationMinutes: null },
    mood: { loggedCount: 0 },
    weight: { loggedCount: 0 },
    anyRecordCount: 0,
  };
}

describe('computeTaskProgress(water_custom_goal)', () => {
  it('回傳當日累積毫升數本身,不是 0/1 旗標', () => {
    expect(computeTaskProgress('water_custom_goal', metricsWithWater(250))).toBe(250);
    expect(computeTaskProgress('water_custom_goal', metricsWithWater(1999))).toBe(1999);
    expect(computeTaskProgress('water_custom_goal', metricsWithWater(2000))).toBe(2000);
    expect(computeTaskProgress('water_custom_goal', metricsWithWater(3500))).toBe(3500);
  });

  it('沒有任何飲水紀錄時回傳 0,不回傳 NaN', () => {
    expect(computeTaskProgress('water_custom_goal', metricsWithWater(0, 0))).toBe(0);
  });
});

describe('computeTaskProgress(其他飲水任務,行為不受本輪修改影響)', () => {
  it('water_first_cup／water_common_bottle 仍以「有紀錄即算」的筆數判定,不使用毫升數門檻', () => {
    expect(computeTaskProgress('water_first_cup', metricsWithWater(50, 1))).toBe(1);
    expect(computeTaskProgress('water_common_bottle', metricsWithWater(50, 1))).toBe(1);
  });
});

describe('computeTaskProgress(活動任務門檻要對應各自的標題,不能共用錯誤的分鐘門檻)', () => {
  it('activity_stretch_3(伸展3分鐘)要用 >=3 分鐘的單次伸展判定,不是 5 分鐘門檻', () => {
    expect(computeTaskProgress('activity_stretch_3', metricsWithActivity({ sessionCount3: 1, sessionCount5: 0 }))).toBe(1);
    expect(computeTaskProgress('activity_stretch_3', metricsWithActivity({ sessionCount3: 0, sessionCount5: 0 }))).toBe(0);
  });

  it('activity_walk_5／activity_walk_10 維持既有的單次 session 門檻,不受本輪修改影響', () => {
    expect(computeTaskProgress('activity_walk_5', metricsWithActivity({ sessionCount5: 1 }))).toBe(1);
    expect(computeTaskProgress('activity_walk_10', metricsWithActivity({ sessionCount10: 1 }))).toBe(1);
  });

  it('activity_accumulate_20(累積活動20分鐘)回傳當日累積分鐘數本身,不是 0/1 旗標', () => {
    expect(computeTaskProgress('activity_accumulate_20', metricsWithActivity({ minutesTotal: 10 }))).toBe(10);
    expect(computeTaskProgress('activity_accumulate_20', metricsWithActivity({ minutesTotal: 19 }))).toBe(19);
    expect(computeTaskProgress('activity_accumulate_20', metricsWithActivity({ minutesTotal: 25 }))).toBe(25);
  });
});

describe('resolveCompletionTarget', () => {
  it('water_custom_goal 一律採用當下的每日飲水目標(正式設定),不沿用產生任務當下寫死的靜態值', () => {
    expect(resolveCompletionTarget('water_custom_goal', 1, 2000)).toBe(2000);
    expect(resolveCompletionTarget('water_custom_goal', 1, 1500)).toBe(1500);
  });

  it('飲水目標非正數時至少取 1,避免門檻變成 0 導致任何進度都判定完成', () => {
    expect(resolveCompletionTarget('water_custom_goal', 1, 0)).toBe(1);
    expect(resolveCompletionTarget('water_custom_goal', 1, -100)).toBe(1);
  });

  it('其他 count 型任務沿用產生任務時的靜態 completionTarget,不受飲水目標影響', () => {
    expect(resolveCompletionTarget('food_log_two_meals', 2, 2000)).toBe(2);
    expect(resolveCompletionTarget('water_first_cup', 1, 2000)).toBe(1);
  });
});

describe('測試10:isAllowed 在安全模式下過濾不安全任務', () => {
  it('標記 excludeIfRestrictedMode 的任務,restrictedMode=true 時一律不推薦', () => {
    const unsafe = makeTemplate({ taskCode: 'unsafe_rapid_loss', safetyTags: ['excludeIfRestrictedMode'] });
    expect(isAllowed(unsafe, makeCtx({ restrictedMode: true }))).toBe(false);
  });

  it('同一個任務在非安全模式下不受這個 tag 影響,仍可推薦', () => {
    const unsafe = makeTemplate({ taskCode: 'unsafe_rapid_loss', safetyTags: ['excludeIfRestrictedMode'] });
    expect(isAllowed(unsafe, makeCtx({ restrictedMode: false }))).toBe(true);
  });

  it('目前任務池(TASK_TEMPLATES)內若未來新增快速減重/禁食/極低熱量/補償運動任務,只要標上這個 tag 就會被安全模式自動排除', () => {
    const badTags = ['rapid_weight_loss', 'fasting', 'very_low_calorie', 'compensatory_exercise'] as const;
    for (const tag of badTags) {
      const unsafe = makeTemplate({ taskCode: `unsafe_${tag}`, safetyTags: ['excludeIfRestrictedMode', tag] });
      expect(isAllowed(unsafe, makeCtx({ restrictedMode: true }))).toBe(false);
    }
  });
});

describe('測試11:isAllowed 在安全模式下仍保留一般紀錄功能', () => {
  it('沒有 excludeIfRestrictedMode 標記的任務,安全模式下仍可正常推薦', () => {
    const safe = makeTemplate({ taskCode: 'safe_task', safetyTags: [] });
    expect(isAllowed(safe, makeCtx({ restrictedMode: true }))).toBe(true);
  });

  it('目前正式任務池(飲食/喝水/體重/睡眠/活動/心情紀錄)在安全模式下全部仍可推薦,一項都不會被誤擋', () => {
    const ctx = makeCtx({ restrictedMode: true });
    const blocked = TASK_TEMPLATES.filter((tpl) => !isAllowed(tpl, ctx));
    expect(blocked.map((t) => t.taskCode)).toEqual([]);
  });

  it('液體限制／運動限制的既有安全篩選規則不受這次調整影響,仍照常運作', () => {
    const fluidTagged = makeTemplate({ taskCode: 'water_task', safetyTags: ['excludeIfFluidLimit'] });
    expect(isAllowed(fluidTagged, makeCtx({ safety: { ...NO_SAFETY, fluidLimit: true } }))).toBe(false);
    const exerciseTagged = makeTemplate({ taskCode: 'exercise_task', safetyTags: ['excludeIfExerciseLimit'] });
    expect(isAllowed(exerciseTagged, makeCtx({ safety: { ...NO_SAFETY, exerciseLimit: true } }))).toBe(false);
  });
});

describe('P9.1 P1 收尾正式定案:過輕安全模式排除規則,從 current BMI／既有 restrictionReason 到 isAllowed 全程串接', () => {
  it('current BMI < 18.5(過輕)時,isRestrictedRecommendationMode 算出的 restrictedMode 會排除所有標記 excludeIfRestrictedMode 的任務(快速減重/極低熱量/禁食/補償性運動等)', () => {
    // 160cm / 47kg ≈ BMI 18.36,< 18.5 門檻
    const restrictedMode = isRestrictedRecommendationMode({ heightCm: HEIGHT_160, currentWeightKg: 47, hasStoredRestriction: false });
    expect(restrictedMode).toBe(true);
    const unsafeTaskCodes = ['unsafe_rapid_weight_loss', 'unsafe_very_low_calorie', 'unsafe_fasting', 'unsafe_compensatory_exercise'];
    for (const taskCode of unsafeTaskCodes) {
      const unsafe = makeTemplate({ taskCode, safetyTags: ['excludeIfRestrictedMode'] });
      expect(isAllowed(unsafe, makeCtx({ restrictedMode }))).toBe(false);
    }
  });

  it('BMI >= 18.5 且沒有其他限制時,restrictedMode 為 false,一般任務池(目前 TASK_TEMPLATES 全部範本)完整恢復,一項都不會被誤擋', () => {
    // 160cm / 55kg ≈ BMI 21.48,>= 18.5 門檻,且沒有其他限制
    const restrictedMode = isRestrictedRecommendationMode({ heightCm: HEIGHT_160, currentWeightKg: 55, hasStoredRestriction: false });
    expect(restrictedMode).toBe(false);
    const ctx = makeCtx({ restrictedMode });
    const blocked = TASK_TEMPLATES.filter((tpl) => !isAllowed(tpl, ctx));
    expect(blocked.map((t) => t.taskCode)).toEqual([]);
  });

  it('即使目前 BMI 正常(>=18.5),既有的 restrictionReason(hasStoredRestriction,例如目標過輕已知情確認)仍可獨立啟動安全模式,排除規則一樣生效', () => {
    const restrictedMode = isRestrictedRecommendationMode({ heightCm: HEIGHT_160, currentWeightKg: 55, hasStoredRestriction: true });
    expect(restrictedMode).toBe(true);
    const unsafe = makeTemplate({ taskCode: 'unsafe_rapid_weight_loss', safetyTags: ['excludeIfRestrictedMode'] });
    expect(isAllowed(unsafe, makeCtx({ restrictedMode }))).toBe(false);
  });
});
