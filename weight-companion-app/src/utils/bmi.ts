/**
 * 集中式 BMI 計算與台灣成人 BMI 體位分類。全 App 只能有這一套判定邏輯,
 * 任何頁面需要 BMI 數值、體位文字、正常範圍或目標安全狀態,一律呼叫這裡的函式,不得自行重算或另外硬編門檻值。
 */

export type BmiStatusCode = 'underweight' | 'normal' | 'overweight' | 'obesity';

/**
 * BMI = 體重(kg) / 身高(m)^2。回傳「全精度」數值,不在此四捨五入——
 * 分類判定(classifyAdultBMI)必須用全精度值比對門檻,UI 顯示才用 toFixed(1),
 * 避免「先四捨五入再分類」在邊界值(例如 18.45)造成誤判。
 * 缺身高/體重、非有限數、或 <=0 一律回傳 null,不回傳 NaN/Infinity/0。
 */
export function calculateBMI(weightKg: number | undefined, heightCm: number | undefined): number | null {
  if (!weightKg || !heightCm) return null;
  if (!Number.isFinite(weightKg) || !Number.isFinite(heightCm)) return null;
  if (weightKg <= 0 || heightCm <= 0) return null;
  const heightM = heightCm / 100;
  const bmi = weightKg / (heightM * heightM);
  return Number.isFinite(bmi) && bmi > 0 ? bmi : null;
}

/** 台灣成人 BMI 體位分類,門檻:<18.5 過輕、<24 正常範圍、<27 過重、其餘肥胖 */
export function classifyAdultBMI(bmi: number): BmiStatusCode {
  if (bmi < 18.5) return 'underweight';
  if (bmi < 24) return 'normal';
  if (bmi < 27) return 'overweight';
  return 'obesity';
}

export interface NormalWeightRange {
  /** 正常範圍下緣,BMI 18.5 */
  minKg: number;
  /** 正常範圍「顯示」上緣,採 BMI 23.9(而非 24)計算,避免使用者誤以為 BMI 24 仍在正常範圍內 */
  maxKg: number;
}

const NORMAL_MIN_BMI = 18.5;
/** 顯示用上緣採 23.9,不用 24——全 App 統一用這個常數,不得在別處另採 24 造成兩套數字 */
const NORMAL_DISPLAY_MAX_BMI = 23.9;

export function calculateNormalWeightRange(heightCm: number | undefined): NormalWeightRange | null {
  if (!heightCm || !Number.isFinite(heightCm) || heightCm <= 0) return null;
  const heightM = heightCm / 100;
  return {
    minKg: NORMAL_MIN_BMI * heightM * heightM,
    maxKg: NORMAL_DISPLAY_MAX_BMI * heightM * heightM,
  };
}

/**
 * 目前體重與「正常範圍顯示上緣」的參考差值(kg)。只在結果 > 0(亦即目前體重高於上緣,
 * 對應 overweight/obesity)才回傳數值,其餘情況回傳 null——呼叫端據此決定要不要顯示這段參考文字。
 */
export function calculateWeightToNormalUpperBound(currentWeightKg: number | undefined, heightCm: number | undefined): number | null {
  if (!currentWeightKg || !Number.isFinite(currentWeightKg) || currentWeightKg <= 0) return null;
  const range = calculateNormalWeightRange(heightCm);
  if (!range) return null;
  const diff = currentWeightKg - range.maxKg;
  return diff > 0 ? diff : null;
}

export type TargetDirection = 'loss' | 'gain' | 'same' | 'unknown';

/**
 * 目標 BMI 的安全分級,和 direction(增重/減重/持平)分開處理,避免一個 enum 同時承擔
 * 「使用者想增重還是減重」與「這個目標 BMI 安不安全」兩種語意(增重目標若 BMI 仍 <18.5,
 * 照樣要走過輕提醒,不能因為方向是增重就跳過)。
 */
export type TargetSafetyStatus =
  | 'insufficient_data'
  | 'severely_underweight_warning_required'
  | 'severely_underweight_acknowledged'
  | 'underweight_warning_required'
  | 'underweight_acknowledged'
  | 'safe_normal'
  | 'overweight_stage_goal'
  | 'obesity_stage_goal';

export interface TargetWeightEvaluation {
  direction: TargetDirection;
  safetyStatus: TargetSafetyStatus;
  /** 全精度目標 BMI,UI 顯示時自行 toFixed(1) */
  targetBmi: number | null;
  targetBmiStatus: BmiStatusCode | null;
  /** 目標體重與目前體重的差值(kg),正值代表目標比目前重 */
  weightDiffKg: number | null;
}

const SEVERE_UNDERWEIGHT_BMI = 16;

export function evaluateTargetWeightStatus(params: {
  heightCm?: number;
  currentWeightKg?: number;
  targetWeightKg?: number;
  /** 是否已有「這個身高+這個目標體重」組合的有效知情確認,見 isUnderweightGoalAcknowledgementValid */
  hasValidAcknowledgement: boolean;
}): TargetWeightEvaluation {
  const { heightCm, currentWeightKg, targetWeightKg, hasValidAcknowledgement } = params;
  const targetBmi = calculateBMI(targetWeightKg, heightCm);
  const targetBmiStatus = targetBmi != null ? classifyAdultBMI(targetBmi) : null;

  const hasValidInputs = !!heightCm && heightCm > 0 && !!currentWeightKg && currentWeightKg > 0
    && !!targetWeightKg && targetWeightKg > 0 && Number.isFinite(heightCm) && Number.isFinite(currentWeightKg) && Number.isFinite(targetWeightKg);

  const weightDiffKg = hasValidInputs ? targetWeightKg! - currentWeightKg! : null;

  if (!hasValidInputs || targetBmi == null) {
    return { direction: 'unknown', safetyStatus: 'insufficient_data', targetBmi, targetBmiStatus, weightDiffKg };
  }

  const direction: TargetDirection = weightDiffKg! > 0 ? 'gain' : weightDiffKg! < 0 ? 'loss' : 'same';

  let safetyStatus: TargetSafetyStatus;
  if (targetBmi < SEVERE_UNDERWEIGHT_BMI) {
    safetyStatus = hasValidAcknowledgement ? 'severely_underweight_acknowledged' : 'severely_underweight_warning_required';
  } else if (targetBmi < NORMAL_MIN_BMI) {
    safetyStatus = hasValidAcknowledgement ? 'underweight_acknowledged' : 'underweight_warning_required';
  } else if (targetBmi < 24) {
    safetyStatus = 'safe_normal';
  } else if (targetBmi < 27) {
    safetyStatus = 'overweight_stage_goal';
  } else {
    safetyStatus = 'obesity_stage_goal';
  }

  return { direction, safetyStatus, targetBmi, targetBmiStatus, weightDiffKg };
}

export function isUnderweightSafetyStatus(status: TargetSafetyStatus): boolean {
  return status === 'underweight_warning_required' || status === 'underweight_acknowledged'
    || status === 'severely_underweight_warning_required' || status === 'severely_underweight_acknowledged';
}

export function isSeverelyUnderweightSafetyStatus(status: TargetSafetyStatus): boolean {
  return status === 'severely_underweight_warning_required' || status === 'severely_underweight_acknowledged';
}

/**
 * 目標 BMI 對應到「我的頁／分析頁」健康摘要要顯示的中性文案 key,沿用與 onboarding 相同的
 * safetyStatus 分級、不重新定義門檻,只是換一組更精簡的摘要文案。回傳 null 代表資料不足
 * (insufficient_data)或此分級沒有對應摘要要顯示。
 */
export function pickTargetSummaryMessageKey(safetyStatus: TargetSafetyStatus): string | null {
  if (isUnderweightSafetyStatus(safetyStatus)) return 'bmi.target.summary.underweightReminder';
  if (safetyStatus === 'safe_normal') return 'target.status.withinNormal';
  if (safetyStatus === 'overweight_stage_goal' || safetyStatus === 'obesity_stage_goal') return 'target.status.stageGoal';
  return null;
}

// ---------------------------------------------------------------------------
// 目前體重(而非目標體重)的安全狀態判定。
//
// 過去安全模式只依「目標 BMI 過輕」啟動,若使用者目前 BMI 已過輕、但目標體重正常,
// 仍會套用一般減重任務推薦——這裡補上以「目前身高 + 目前體重」為準的獨立判定,
// 和 evaluateTargetWeightStatus/UnderweightGoalAcknowledgement 完全分開:
// 不需要兩層知情確認、不強迫使用者修改目前或目標體重,只影響任務推薦與提醒文案。
// 全 App 判斷「現在該不該套用安全推薦限制」一律呼叫這裡的函式,不得在 UI 元件內另行各自判斷。
// ---------------------------------------------------------------------------

export type CurrentWeightSafetyStatus = 'insufficient_data' | 'normal_or_above' | 'underweight' | 'severely_underweight';

export interface CurrentWeightSafetyEvaluation {
  status: CurrentWeightSafetyStatus;
  /** 全精度目前 BMI,UI 顯示時自行 toFixed(1) */
  currentBmi: number | null;
}

/**
 * 純函式,每次呼叫都用當下傳入的身高/體重重新計算,不快取、不讀取任何 store——
 * 呼叫端(元件)只要用最新的 heightCm/currentWeightKg 呼叫,就自然達到「體重或身高
 * 更新後即時重新判定」的效果,不需要額外的重算或訂閱邏輯。
 * 缺身高或體重、或計算失敗(見 calculateBMI)一律回傳 insufficient_data,不誤判、不回傳 NaN。
 */
export function evaluateCurrentWeightSafetyStatus(params: { heightCm?: number; currentWeightKg?: number }): CurrentWeightSafetyEvaluation {
  const currentBmi = calculateBMI(params.currentWeightKg, params.heightCm);
  if (currentBmi == null) return { status: 'insufficient_data', currentBmi: null };
  if (currentBmi < SEVERE_UNDERWEIGHT_BMI) return { status: 'severely_underweight', currentBmi };
  if (currentBmi < NORMAL_MIN_BMI) return { status: 'underweight', currentBmi };
  return { status: 'normal_or_above', currentBmi };
}

export function isCurrentWeightRestricted(status: CurrentWeightSafetyStatus): boolean {
  return status === 'underweight' || status === 'severely_underweight';
}

export function isCurrentWeightSeverelyUnderweight(status: CurrentWeightSafetyStatus): boolean {
  return status === 'severely_underweight';
}

/**
 * 集中式「安全推薦模式」總判定:目前 BMI 過輕「或」既有的限制條件(目標 BMI 過輕、安全篩選高風險項目等,
 * 由呼叫端透過 hasStoredRestriction 傳入,例如 hasActiveRestriction(challenge.restrictionReasons))
 * 任一觸發即整體視為 restrictedMode——用「或」合併、不疊加計次,兩者同時過輕時安全模式只生效一次,
 * 不會出現重複或互相衝突的提醒。
 */
export function isRestrictedRecommendationMode(params: {
  heightCm?: number;
  currentWeightKg?: number;
  hasStoredRestriction: boolean;
}): boolean {
  if (params.hasStoredRestriction) return true;
  return isCurrentWeightRestricted(evaluateCurrentWeightSafetyStatus(params).status);
}

/**
 * 目前 BMI 過輕時,「我的頁／設定摘要」要顯示的中性提醒文案 key——不羞辱、不鼓勵繼續下降,
 * 也不強迫使用者修改體重。嚴重過輕(<16)另外回傳更強的提醒文案 key,一般過輕與資料不足
 * 則分別回傳一般提醒 key 或 null(insufficient_data 或已在正常範圍以上時不顯示任何提醒)。
 */
export function pickCurrentWeightSummaryMessageKey(status: CurrentWeightSafetyStatus): string | null {
  if (status === 'severely_underweight') return 'bmi.current.summary.severelyUnderweightReminder';
  if (status === 'underweight') return 'bmi.current.summary.underweightReminder';
  return null;
}
