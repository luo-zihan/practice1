import { describe, expect, it } from 'vitest';
import {
  calculateBMI, calculateNormalWeightRange, calculateWeightToNormalUpperBound, classifyAdultBMI, evaluateCurrentWeightSafetyStatus,
  evaluateTargetWeightStatus, isCurrentWeightRestricted, isCurrentWeightSeverelyUnderweight, isRestrictedRecommendationMode,
  pickCurrentWeightSummaryMessageKey, pickTargetSummaryMessageKey,
} from './bmi';
import { isUnderweightGoalAcknowledgementValid, type UnderweightGoalAcknowledgement } from './underweightAcknowledgement';

describe('calculateBMI', () => {
  it('計算案例 A:155cm / 70kg 約 29.1', () => {
    expect(calculateBMI(70, 155)).toBeCloseTo(29.14, 1);
  });

  it('缺少身高或體重回傳 null', () => {
    expect(calculateBMI(undefined, 155)).toBeNull();
    expect(calculateBMI(70, undefined)).toBeNull();
  });

  it('身高或體重小於等於 0 回傳 null,不回傳 NaN/Infinity/0', () => {
    expect(calculateBMI(0, 155)).toBeNull();
    expect(calculateBMI(70, 0)).toBeNull();
    expect(calculateBMI(-70, 155)).toBeNull();
    expect(calculateBMI(70, -155)).toBeNull();
  });

  it('非有限數回傳 null', () => {
    expect(calculateBMI(Number.NaN, 155)).toBeNull();
    expect(calculateBMI(70, Number.POSITIVE_INFINITY)).toBeNull();
  });
});

describe('classifyAdultBMI', () => {
  it('台灣成人 BMI 四級分類邊界', () => {
    expect(classifyAdultBMI(18.4)).toBe('underweight');
    expect(classifyAdultBMI(18.5)).toBe('normal');
    expect(classifyAdultBMI(23.9)).toBe('normal');
    expect(classifyAdultBMI(24)).toBe('overweight');
    expect(classifyAdultBMI(26.9)).toBe('overweight');
    expect(classifyAdultBMI(27)).toBe('obesity');
  });

  it('先分類再四捨五入,邊界值不因四捨五入誤判(18.45 應為 underweight 而非 normal)', () => {
    expect(classifyAdultBMI(18.45)).toBe('underweight');
  });
});

describe('calculateNormalWeightRange', () => {
  it('採 18.5 / 23.9 計算上下限,案例 A 約 44.4～57.4 kg', () => {
    const range = calculateNormalWeightRange(155)!;
    expect(range.minKg).toBeCloseTo(44.44, 1);
    expect(range.maxKg).toBeCloseTo(57.43, 1);
  });

  it('缺少身高回傳 null', () => {
    expect(calculateNormalWeightRange(undefined)).toBeNull();
    expect(calculateNormalWeightRange(0)).toBeNull();
  });
});

describe('calculateWeightToNormalUpperBound', () => {
  it('案例 A:70kg 與上緣約 57.4kg 相差約 12.6 kg', () => {
    const diff = calculateWeightToNormalUpperBound(70, 155);
    expect(diff).not.toBeNull();
    expect(diff!).toBeCloseTo(12.57, 1);
  });

  it('體重未超過上緣時回傳 null(結果需 > 0 才顯示)', () => {
    expect(calculateWeightToNormalUpperBound(50, 155)).toBeNull();
  });

  it('缺少身高或體重回傳 null', () => {
    expect(calculateWeightToNormalUpperBound(undefined, 155)).toBeNull();
    expect(calculateWeightToNormalUpperBound(70, undefined)).toBeNull();
  });
});

describe('evaluateTargetWeightStatus', () => {
  it('案例 B:155cm/70kg -> 55kg,約 22.9 BMI,safe_normal,方向 loss', () => {
    const r = evaluateTargetWeightStatus({ heightCm: 155, currentWeightKg: 70, targetWeightKg: 55, hasValidAcknowledgement: false });
    expect(r.targetBmi).toBeCloseTo(22.9, 1);
    expect(r.safetyStatus).toBe('safe_normal');
    expect(r.direction).toBe('loss');
  });

  it('案例 C:155cm/70kg -> 40kg,約 16.6 BMI,underweight_warning_required(未確認)', () => {
    const r = evaluateTargetWeightStatus({ heightCm: 155, currentWeightKg: 70, targetWeightKg: 40, hasValidAcknowledgement: false });
    expect(r.targetBmi).toBeCloseTo(16.65, 1);
    expect(r.safetyStatus).toBe('underweight_warning_required');
  });

  it('案例 C 已有效確認後轉為 underweight_acknowledged', () => {
    const r = evaluateTargetWeightStatus({ heightCm: 155, currentWeightKg: 70, targetWeightKg: 40, hasValidAcknowledgement: true });
    expect(r.safetyStatus).toBe('underweight_acknowledged');
  });

  it('案例 D:155cm/70kg -> 37kg,約 15.4 BMI,屬 severely_underweight 分級', () => {
    const r = evaluateTargetWeightStatus({ heightCm: 155, currentWeightKg: 70, targetWeightKg: 37, hasValidAcknowledgement: false });
    expect(r.targetBmi).toBeCloseTo(15.4, 1);
    expect(r.safetyStatus).toBe('severely_underweight_warning_required');
  });

  it('案例 E:170cm/75kg -> 72kg,目前與預計皆 overweight,階段性目標', () => {
    const current = calculateBMI(75, 170)!;
    const target = evaluateTargetWeightStatus({ heightCm: 170, currentWeightKg: 75, targetWeightKg: 72, hasValidAcknowledgement: false });
    expect(classifyAdultBMI(current)).toBe('overweight');
    expect(target.targetBmiStatus).toBe('overweight');
    expect(target.safetyStatus).toBe('overweight_stage_goal');
  });

  it('案例 F:目標等於目前體重 -> same', () => {
    const r = evaluateTargetWeightStatus({ heightCm: 165, currentWeightKg: 60, targetWeightKg: 60, hasValidAcknowledgement: false });
    expect(r.direction).toBe('same');
  });

  it('案例 G:目標高於目前體重 -> gain,不誤判為減重,即使身高體重都在安全範圍', () => {
    const r = evaluateTargetWeightStatus({ heightCm: 165, currentWeightKg: 48, targetWeightKg: 52, hasValidAcknowledgement: false });
    expect(r.direction).toBe('gain');
    expect(r.weightDiffKg).toBeCloseTo(4, 5);
  });

  it('增重方向但目標 BMI 仍過輕時,依然要求過輕確認(不能因為方向是增重就跳過)', () => {
    const r = evaluateTargetWeightStatus({ heightCm: 165, currentWeightKg: 40, targetWeightKg: 44, hasValidAcknowledgement: false });
    expect(r.direction).toBe('gain');
    expect(r.safetyStatus).toBe('underweight_warning_required');
  });

  it('案例 J:缺少身高時回傳 insufficient_data,不回傳 NaN/Infinity/錯誤分類', () => {
    const r = evaluateTargetWeightStatus({ heightCm: undefined, currentWeightKg: 70, targetWeightKg: 55, hasValidAcknowledgement: false });
    expect(r.safetyStatus).toBe('insufficient_data');
    expect(r.targetBmi).toBeNull();
    expect(r.targetBmiStatus).toBeNull();
  });
});

describe('pickTargetSummaryMessageKey', () => {
  it('過輕(含加強提醒)一律回傳中性提醒摘要 key,不因是否已知情確認而不同', () => {
    expect(pickTargetSummaryMessageKey('underweight_warning_required')).toBe('bmi.target.summary.underweightReminder');
    expect(pickTargetSummaryMessageKey('underweight_acknowledged')).toBe('bmi.target.summary.underweightReminder');
    expect(pickTargetSummaryMessageKey('severely_underweight_warning_required')).toBe('bmi.target.summary.underweightReminder');
    expect(pickTargetSummaryMessageKey('severely_underweight_acknowledged')).toBe('bmi.target.summary.underweightReminder');
  });

  it('safe_normal 回傳「位於正常範圍內」key', () => {
    expect(pickTargetSummaryMessageKey('safe_normal')).toBe('target.status.withinNormal');
  });

  it('過重/肥胖階段性目標回傳「可作為階段性目標」key', () => {
    expect(pickTargetSummaryMessageKey('overweight_stage_goal')).toBe('target.status.stageGoal');
    expect(pickTargetSummaryMessageKey('obesity_stage_goal')).toBe('target.status.stageGoal');
  });

  it('資料不足回傳 null,不回傳任何摘要 key', () => {
    expect(pickTargetSummaryMessageKey('insufficient_data')).toBeNull();
  });
});

function makeAck(overrides: Partial<UnderweightGoalAcknowledgement> = {}): UnderweightGoalAcknowledgement {
  return {
    id: 'ack_1',
    targetWeightKg: 40,
    targetBMI: calculateBMI(40, 155)!,
    heightCmSnapshot: 155,
    currentWeightKgSnapshot: 70,
    acknowledgedAt: new Date().toISOString(),
    warningVersion: 1,
    language: 'zh-TW',
    checkboxConfirmed: true,
    secondConfirmationConfirmed: true,
    severity: 'underweight',
    ...overrides,
  };
}

describe('isUnderweightGoalAcknowledgementValid', () => {
  it('身高與目標體重都相符時有效', () => {
    const ack = makeAck();
    const targetBmi = calculateBMI(40, 155);
    expect(isUnderweightGoalAcknowledgementValid(ack, 155, 70, 40, targetBmi)).toBe(true);
  });

  it('沒有 acknowledgement 時無效', () => {
    expect(isUnderweightGoalAcknowledgementValid(undefined, 155, 70, 40, calculateBMI(40, 155))).toBe(false);
  });

  it('未完成兩層確認時無效', () => {
    const ack = makeAck({ secondConfirmationConfirmed: false });
    expect(isUnderweightGoalAcknowledgementValid(ack, 155, 70, 40, calculateBMI(40, 155))).toBe(false);
  });

  it('案例 I:目標從 40kg 改成 55kg 後,舊 acknowledgement 不再適用', () => {
    const ack = makeAck();
    const targetBmi = calculateBMI(55, 155);
    expect(isUnderweightGoalAcknowledgementValid(ack, 155, 70, 55, targetBmi)).toBe(false);
  });

  it('案例 I:再改成另一個過輕值 39kg,不可直接沿用 40kg 的 acknowledgement', () => {
    const ack = makeAck();
    const targetBmi = calculateBMI(39, 155);
    expect(isUnderweightGoalAcknowledgementValid(ack, 155, 70, 39, targetBmi)).toBe(false);
  });

  it('身高改變後舊 acknowledgement 不再適用', () => {
    const ack = makeAck();
    const targetBmi = calculateBMI(40, 160);
    expect(isUnderweightGoalAcknowledgementValid(ack, 160, 70, 40, targetBmi)).toBe(false);
  });

  it('目前體重變動不影響有效性(目前體重只是快照,不是判斷條件)', () => {
    const ack = makeAck();
    const targetBmi = calculateBMI(40, 155);
    expect(isUnderweightGoalAcknowledgementValid(ack, 155, 68, 40, targetBmi)).toBe(true);
  });

  it('回歸測試:42kg 的 acknowledgement 不可直接套用到 37kg', () => {
    const ack = makeAck({ targetWeightKg: 42, targetBMI: calculateBMI(42, 155)! });
    const targetBmi = calculateBMI(37, 155);
    expect(isUnderweightGoalAcknowledgementValid(ack, 155, 70, 37, targetBmi)).toBe(false);
  });

  it('回歸測試:80lb 的 acknowledgement(換算成 kg 儲存)不可直接套用到 90lb', () => {
    const kgPerLb = 0.45359237;
    const height = 160;
    const ack80lb = makeAck({ heightCmSnapshot: height, targetWeightKg: 80 * kgPerLb, targetBMI: calculateBMI(80 * kgPerLb, height)! });
    const target90lbKg = 90 * kgPerLb;
    const targetBmi = calculateBMI(target90lbKg, height);
    expect(isUnderweightGoalAcknowledgementValid(ack80lb, height, undefined, target90lbKg, targetBmi)).toBe(false);
  });

  it('目標調高到 BMI 18.5 以上時不需要 acknowledgement(evaluateTargetWeightStatus 不再要求)', () => {
    const r = evaluateTargetWeightStatus({ heightCm: 155, currentWeightKg: 70, targetWeightKg: 55, hasValidAcknowledgement: false });
    expect(r.safetyStatus).not.toMatch(/underweight/);
  });
});

// 身高 160cm(1.6m,面積 2.56)方便用「BMI * 2.56」反推精確體重,對齊邊界值測試
const HEIGHT_160 = 160;
const weightForBmi = (bmi: number) => bmi * 1.6 * 1.6;

describe('evaluateCurrentWeightSafetyStatus(目前體重過輕安全模式,和目標 BMI 評估完全分開判斷)', () => {
  it('測試1:currentBMI 18.4 判定為 underweight(啟動安全模式)', () => {
    const r = evaluateCurrentWeightSafetyStatus({ heightCm: HEIGHT_160, currentWeightKg: weightForBmi(18.4) });
    expect(r.currentBmi).toBeCloseTo(18.4, 5);
    expect(r.status).toBe('underweight');
    expect(isCurrentWeightRestricted(r.status)).toBe(true);
  });

  it('測試2:currentBMI 18.5 判定為 normal_or_above,不因目前體重啟動安全模式', () => {
    const r = evaluateCurrentWeightSafetyStatus({ heightCm: HEIGHT_160, currentWeightKg: weightForBmi(18.5) });
    expect(r.currentBmi).toBeCloseTo(18.5, 5);
    expect(r.status).toBe('normal_or_above');
    expect(isCurrentWeightRestricted(r.status)).toBe(false);
  });

  it('測試3:currentBMI 15.9 判定為 severely_underweight(啟動嚴重過輕提醒狀態)', () => {
    const r = evaluateCurrentWeightSafetyStatus({ heightCm: HEIGHT_160, currentWeightKg: weightForBmi(15.9) });
    expect(r.currentBmi).toBeCloseTo(15.9, 5);
    expect(r.status).toBe('severely_underweight');
    expect(isCurrentWeightSeverelyUnderweight(r.status)).toBe(true);
  });

  it('測試9/12:缺少身高回傳 insufficient_data,不回傳 NaN 或誤判', () => {
    const r = evaluateCurrentWeightSafetyStatus({ heightCm: undefined, currentWeightKg: 45 });
    expect(r.status).toBe('insufficient_data');
    expect(r.currentBmi).toBeNull();
    expect(Number.isNaN(r.currentBmi as unknown as number)).toBe(false);
  });

  it('測試9/12:缺少體重回傳 insufficient_data,不回傳 NaN 或誤判', () => {
    const r = evaluateCurrentWeightSafetyStatus({ heightCm: HEIGHT_160, currentWeightKg: undefined });
    expect(r.status).toBe('insufficient_data');
    expect(r.currentBmi).toBeNull();
  });

  it('測試7:體重更新跨過 18.5 後即時重算(純函式,同一組呼叫用新體重就會得到新結果,不需額外重算邏輯)', () => {
    const before = evaluateCurrentWeightSafetyStatus({ heightCm: HEIGHT_160, currentWeightKg: weightForBmi(19) });
    expect(before.status).toBe('normal_or_above');
    const after = evaluateCurrentWeightSafetyStatus({ heightCm: HEIGHT_160, currentWeightKg: weightForBmi(18) });
    expect(after.status).toBe('underweight');
  });

  it('測試8:身高更新後即時重算(同一體重,身高變動會改變 BMI 分級)', () => {
    const weightKg = 45;
    const beforeTaller = evaluateCurrentWeightSafetyStatus({ heightCm: 170, currentWeightKg: weightKg }); // BMI ≈ 15.6
    expect(beforeTaller.status).toBe('severely_underweight');
    const afterShorter = evaluateCurrentWeightSafetyStatus({ heightCm: 145, currentWeightKg: weightKg }); // BMI ≈ 21.4
    expect(afterShorter.status).toBe('normal_or_above');
  });
});

describe('pickCurrentWeightSummaryMessageKey(中性提醒文案,不羞辱、不鼓勵繼續下降)', () => {
  it('underweight 回傳一般過輕提醒 key', () => {
    expect(pickCurrentWeightSummaryMessageKey('underweight')).toBe('bmi.current.summary.underweightReminder');
  });

  it('severely_underweight 回傳更強的嚴重過輕提醒 key,和一般過輕不同', () => {
    const key = pickCurrentWeightSummaryMessageKey('severely_underweight');
    expect(key).toBe('bmi.current.summary.severelyUnderweightReminder');
    expect(key).not.toBe(pickCurrentWeightSummaryMessageKey('underweight'));
  });

  it('normal_or_above／insufficient_data 都不顯示任何提醒', () => {
    expect(pickCurrentWeightSummaryMessageKey('normal_or_above')).toBeNull();
    expect(pickCurrentWeightSummaryMessageKey('insufficient_data')).toBeNull();
  });
});

describe('isRestrictedRecommendationMode(集中式安全推薦模式總判定)', () => {
  it('測試4:目標正常、目前過輕 -> 仍啟動安全模式(目前 BMI 這一層原本會被忽略的情境)', () => {
    const restricted = isRestrictedRecommendationMode({
      heightCm: HEIGHT_160, currentWeightKg: weightForBmi(17), hasStoredRestriction: false,
    });
    expect(restricted).toBe(true);
  });

  it('測試5:目前正常、目標過輕 -> 沿用既有目標過輕流程(由呼叫端透過 hasStoredRestriction 傳入)', () => {
    const restricted = isRestrictedRecommendationMode({
      heightCm: HEIGHT_160, currentWeightKg: weightForBmi(22), hasStoredRestriction: true,
    });
    expect(restricted).toBe(true);
    // 目前體重本身的資料狀態不受影響,仍是 normal_or_above,不會被誤標為目前過輕
    expect(evaluateCurrentWeightSafetyStatus({ heightCm: HEIGHT_160, currentWeightKg: weightForBmi(22) }).status).toBe('normal_or_above');
  });

  it('測試6:目前與目標都過輕 -> 只生效一次,不重複或衝突(仍是單一 boolean true)', () => {
    const restricted = isRestrictedRecommendationMode({
      heightCm: HEIGHT_160, currentWeightKg: weightForBmi(17), hasStoredRestriction: true,
    });
    expect(restricted).toBe(true);
  });

  it('一般情況(目前與目標皆正常、也沒有其他限制)不啟動安全模式', () => {
    const restricted = isRestrictedRecommendationMode({
      heightCm: HEIGHT_160, currentWeightKg: weightForBmi(22), hasStoredRestriction: false,
    });
    expect(restricted).toBe(false);
  });

  it('缺少身高或體重時不誤啟動安全模式(insufficient_data 不算過輕)', () => {
    expect(isRestrictedRecommendationMode({ heightCm: undefined, currentWeightKg: undefined, hasStoredRestriction: false })).toBe(false);
  });
});
