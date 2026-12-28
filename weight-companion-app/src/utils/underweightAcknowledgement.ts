import { calculateBMI } from './bmi';

export type UnderweightAckSeverity = 'underweight' | 'severely_underweight';

/**
 * 過輕目標知情確認紀錄。純本機資料,不上傳、不公開、不分享,不是醫療同意書——
 * 只代表使用者在「這個身高+這個目標體重」組合下已完整看過風險提醒並完成兩層確認。
 * 一律綁定當時的身高/目前體重/目標體重快照,身高或目標體重之後有明顯變化時,
 * 這筆紀錄就不再視為有效(見 isUnderweightGoalAcknowledgementValid),不可只存一個永久 true/false。
 */
export interface UnderweightGoalAcknowledgement {
  id: string;
  targetWeightKg: number;
  targetBMI: number;
  heightCmSnapshot: number;
  currentWeightKgSnapshot?: number;
  acknowledgedAt: string;
  /** 風險提醒文案版本,未來調整警語內容時遞增,可用來判斷舊確認是否需要以新版重新閱讀 */
  warningVersion: number;
  language: string;
  checkboxConfirmed: boolean;
  secondConfirmationConfirmed: boolean;
  severity: UnderweightAckSeverity;
  /** 對應的挑戰/草稿 id,onboarding 階段尚無正式 challenge id 時可為 undefined,僅作稽核用途,不參與有效性判斷 */
  goalId?: string;
}

export const CURRENT_WARNING_VERSION = 1;
/** 身高/目標體重的浮點誤差容忍值,避免單位換算(cm↔in、kg↔lb)造成的微小捨入誤差被誤判為「使用者改了目標」 */
const FLOAT_TOLERANCE = 0.05;

/**
 * 判斷一筆過輕知情確認,對「現在這個身高+這個目標體重+這個目標BMI」是否仍然有效。
 * 目前體重(currentWeightKg)只作為函式簽章的一部分(對齊規格),不是有效性判斷條件——
 * 使用者日常補登體重本來就會變動,不應因此逼使用者對同一個目標重新閱讀一次過輕提醒;
 * 真正會讓確認失效的只有:身高變了、目標體重變了,或目標 BMI 因故算出不同結果(防呆用途)。
 */
export function isUnderweightGoalAcknowledgementValid(
  acknowledgement: UnderweightGoalAcknowledgement | undefined,
  heightCm: number | undefined,
  _currentWeightKg: number | undefined,
  targetWeightKg: number | undefined,
  targetBMI: number | null,
): boolean {
  if (!acknowledgement) return false;
  if (!acknowledgement.checkboxConfirmed || !acknowledgement.secondConfirmationConfirmed) return false;
  if (!heightCm || !targetWeightKg || targetBMI == null) return false;

  if (Math.abs(acknowledgement.heightCmSnapshot - heightCm) > FLOAT_TOLERANCE) return false;
  if (Math.abs(acknowledgement.targetWeightKg - targetWeightKg) > FLOAT_TOLERANCE) return false;

  // 防呆:用快照的身高/目標體重重算一次 BMI,應與確認當時記錄的 targetBMI 一致,
  // 且應與呼叫端傳入的目前 targetBMI 一致,避免資料被意外改動後仍被誤判為有效
  const recomputed = calculateBMI(acknowledgement.targetWeightKg, acknowledgement.heightCmSnapshot);
  if (recomputed == null || Math.abs(recomputed - acknowledgement.targetBMI) > FLOAT_TOLERANCE) return false;
  if (Math.abs(acknowledgement.targetBMI - targetBMI) > FLOAT_TOLERANCE) return false;

  return true;
}
