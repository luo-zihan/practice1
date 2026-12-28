import { beforeEach, describe, expect, it } from 'vitest';
import { useRecordStore } from './recordStore';
import { latestWeightKg } from '../services/unitUtil';
import { calculateBMI, evaluateCurrentWeightSafetyStatus } from '../utils/bmi';
import { computeTaskProgress } from '../services/taskService';

const DATE = '2026-08-01';
const OTHER_DATE = '2026-08-02';
const HEIGHT_CM = 160;

beforeEach(() => {
  useRecordStore.getState().resetAll();
});

describe('測試4:刪除喝水後重算當日累積量', () => {
  it('刪除其中一筆水量紀錄後,getMetricsForDate 的 totalMl 立即反映剩餘紀錄', () => {
    const a = useRecordStore.getState().addWater(DATE, 500);
    useRecordStore.getState().addWater(DATE, 300);
    expect(useRecordStore.getState().getMetricsForDate(DATE).water.totalMl).toBe(800);

    useRecordStore.getState().removeWater(a.id);

    const metrics = useRecordStore.getState().getMetricsForDate(DATE);
    expect(metrics.water.totalMl).toBe(300);
    expect(metrics.water.entryCount).toBe(1);
  });

  it('removeWater 只刪除指定 id,不影響其他日期的水量紀錄', () => {
    useRecordStore.getState().addWater(DATE, 500);
    const otherDay = useRecordStore.getState().addWater(OTHER_DATE, 700);

    useRecordStore.getState().removeWater(otherDay.id);

    expect(useRecordStore.getState().getMetricsForDate(DATE).water.totalMl).toBe(500);
    expect(useRecordStore.getState().getMetricsForDate(OTHER_DATE).water.totalMl).toBe(0);
  });
});

describe('測試5:刪除飲食後重算主要餐次', () => {
  it('刪除其中一筆正餐後,mealCount 從 2 變回 1(2/2 的任務門檻會因此回到 1/2)', () => {
    useRecordStore.getState().addFood({ date: DATE, mealType: 'breakfast', items: [{ foodId: 'egg', portion: 1, confidence: 'official' }] });
    const lunch = useRecordStore.getState().addFood({ date: DATE, mealType: 'lunch', items: [{ foodId: 'rice', portion: 1, confidence: 'official' }] });
    expect(useRecordStore.getState().getMetricsForDate(DATE).food.mealCount).toBe(2);

    useRecordStore.getState().removeFood(lunch.id);

    expect(useRecordStore.getState().getMetricsForDate(DATE).food.mealCount).toBe(1);
  });

  it('編輯(updateFood)整餐內容不會被誤判為新增一筆——紀錄筆數不變,只有內容更新', () => {
    const entry = useRecordStore.getState().addFood({ date: DATE, mealType: 'breakfast', items: [{ foodId: 'egg', portion: 1, confidence: 'official' }] });
    expect(useRecordStore.getState().foodEntries).toHaveLength(1);

    useRecordStore.getState().updateFood(entry.id, { mealType: 'lunch', items: [{ foodId: 'rice', portion: 2, confidence: 'official' }] });

    const all = useRecordStore.getState().foodEntries;
    expect(all).toHaveLength(1);
    expect(all[0].id).toBe(entry.id);
    expect(all[0].mealType).toBe('lunch');
    expect(all[0].items[0].portion).toBe(2);
  });
});

describe('測試6/7:刪除最新體重後回退上一筆並重算 BMI;沒有體重時不顯示 NaN', () => {
  it('刪除最新一筆體重後,latestWeightKg 自動回退到上一筆有效體重,BMI 跟著重算', () => {
    useRecordStore.getState().addWeight({ date: '2026-07-30', time: '08:00', weightKg: 55, context: 'morning', isOutlierConfirmed: true });
    const latest = useRecordStore.getState().addWeight({ date: DATE, time: '08:00', weightKg: 45, context: 'morning', isOutlierConfirmed: true });

    expect(latestWeightKg(useRecordStore.getState().weightEntries)).toBe(45);
    expect(calculateBMI(45, HEIGHT_CM)).toBeCloseTo(17.58, 1);

    useRecordStore.getState().removeWeight(latest.id);

    const fallbackWeight = latestWeightKg(useRecordStore.getState().weightEntries);
    expect(fallbackWeight).toBe(55);
    expect(calculateBMI(fallbackWeight, HEIGHT_CM)).toBeCloseTo(21.48, 1);
  });

  it('沒有上一筆體重時,latestWeightKg 回傳 undefined、BMI 回傳 null,不是 NaN', () => {
    const only = useRecordStore.getState().addWeight({ date: DATE, time: '08:00', weightKg: 45, context: 'morning', isOutlierConfirmed: true });
    useRecordStore.getState().removeWeight(only.id);

    const weight = latestWeightKg(useRecordStore.getState().weightEntries);
    expect(weight).toBeUndefined();
    const bmi = calculateBMI(weight, HEIGHT_CM);
    expect(bmi).toBeNull();
    expect(Number.isNaN(bmi as unknown as number)).toBe(false);

    const status = evaluateCurrentWeightSafetyStatus({ heightCm: HEIGHT_CM, currentWeightKg: weight });
    expect(status.status).toBe('insufficient_data');
    expect(status.currentBmi).toBeNull();
  });
});

describe('測試8:編輯體重跨過 BMI 18.5 後,安全模式即時重算', () => {
  it('updateWeight 把體重從過輕改回正常後,evaluateCurrentWeightSafetyStatus 立即反映新狀態', () => {
    const entry = useRecordStore.getState().addWeight({ date: DATE, time: '08:00', weightKg: 45, context: 'morning', isOutlierConfirmed: true }); // BMI ≈ 17.6,過輕
    const before = evaluateCurrentWeightSafetyStatus({ heightCm: HEIGHT_CM, currentWeightKg: latestWeightKg(useRecordStore.getState().weightEntries) });
    expect(before.status).toBe('underweight');

    useRecordStore.getState().updateWeight(entry.id, { weightKg: 50 }); // BMI = 19.53,回到正常

    const after = evaluateCurrentWeightSafetyStatus({ heightCm: HEIGHT_CM, currentWeightKg: latestWeightKg(useRecordStore.getState().weightEntries) });
    expect(after.status).toBe('normal_or_above');
  });
});

describe('測試9:刪除活動後重算分鐘任務', () => {
  it('刪除一筆運動紀錄後,累積活動分鐘數與對應任務進度立即減少', () => {
    useRecordStore.getState().addExercise({ date: DATE, type: 'walk', minutes: 15, intensity: 'low', feeling: 3, discomfort: 'none' });
    const second = useRecordStore.getState().addExercise({ date: DATE, type: 'run', minutes: 10, intensity: 'medium', feeling: 3, discomfort: 'none' });

    const before = useRecordStore.getState().getMetricsForDate(DATE);
    expect(before.activity.minutesTotal).toBe(25);
    expect(computeTaskProgress('activity_accumulate_20', before)).toBe(25);

    useRecordStore.getState().removeExercise(second.id);

    const after = useRecordStore.getState().getMetricsForDate(DATE);
    expect(after.activity.minutesTotal).toBe(15);
    expect(computeTaskProgress('activity_accumulate_20', after)).toBe(15); // 從已達成(>=20)回到未達成
  });

  it('編輯(updateExercise)不會被誤判為新增一筆——紀錄筆數不變', () => {
    const entry = useRecordStore.getState().addExercise({ date: DATE, type: 'walk', minutes: 15, intensity: 'low', feeling: 3, discomfort: 'none' });
    useRecordStore.getState().updateExercise(entry.id, { minutes: 30, type: 'run' });

    const all = useRecordStore.getState().exerciseEntries;
    expect(all).toHaveLength(1);
    expect(all[0].id).toBe(entry.id);
    expect(all[0].minutes).toBe(30);
    expect(all[0].type).toBe('run');
  });
});

describe('測試10:編輯睡眠後依新起床日期歸屬', () => {
  it('updateSleep 沿用呼叫端傳入的 date(對齊 SleepRecordPage 既有規則),不會因為調整時間而跑到別的日期分組', () => {
    const entry = useRecordStore.getState().addSleep({
      date: DATE, sleepAt: '2026-07-31T23:00:00.000Z', wakeAt: '2026-08-01T07:00:00.000Z', sleepType: 'main',
    });
    expect(useRecordStore.getState().getMetricsForDate(DATE).sleep.loggedCount).toBe(1);

    // 編輯睡眠時間本身,但沿用同一個起床日期(SleepRecordPage 的 buildPayload 固定用頁面的 date)
    useRecordStore.getState().updateSleep(entry.id, {
      date: DATE, sleepAt: '2026-07-31T22:30:00.000Z', wakeAt: '2026-08-01T06:30:00.000Z',
    });

    const all = useRecordStore.getState().sleepEntries;
    expect(all).toHaveLength(1);
    expect(all[0].date).toBe(DATE);
    expect(useRecordStore.getState().getMetricsForDate(DATE).sleep.loggedCount).toBe(1);
    expect(useRecordStore.getState().getMetricsForDate(OTHER_DATE).sleep.loggedCount).toBe(0);
  });
});
