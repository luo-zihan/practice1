import type { WeightEntry, Language } from '../types';
import { translate } from '../i18n';

export const KG_PER_LB = 0.45359237;
export const CM_PER_INCH = 2.54;

export const HEIGHT_MIN_CM = 100;
export const HEIGHT_MAX_CM = 250;
export const WEIGHT_MIN_KG = 25;
export const WEIGHT_MAX_KG = 350;

export function kgToDisplayWeight(kg: number, unit: 'kg' | 'lb'): number {
  return unit === 'lb' ? kg / KG_PER_LB : kg;
}

export function displayToKg(value: number, unit: 'kg' | 'lb'): number {
  return unit === 'lb' ? value * KG_PER_LB : value;
}

export function cmToFtIn(cm: number): { ft: number; in: number } {
  const totalIn = cm / CM_PER_INCH;
  const ft = Math.floor(totalIn / 12);
  return { ft, in: totalIn - ft * 12 };
}

export function ftInToCm(ft: number, inch: number): number {
  return (ft * 12 + inch) * CM_PER_INCH;
}

export function isHeightPlausible(cm: number): boolean {
  return cm >= HEIGHT_MIN_CM && cm <= HEIGHT_MAX_CM;
}

export function isWeightPlausible(kg: number): boolean {
  return kg >= WEIGHT_MIN_KG && kg <= WEIGHT_MAX_KG;
}

const WEIGHT_DIFF_SAME_TOLERANCE_KG = 0.05;

/**
 * 集中式體重差異文案:UI 一律不再直接顯示帶正負號的數字(-28.4 kg 這類不直覺的寫法),
 * 一律轉成「比目前體重少/多 X.X kg」或「與目前體重相同」。kg/lb 依 displayUnit 換算顯示,
 * 資料層(currentWeightKg/targetWeightKg)仍只吃 kg,這裡只負責格式化,不影響 BMI 計算。
 */
export function formatWeightDifference(
  currentWeightKg: number | undefined,
  targetWeightKg: number | undefined,
  displayUnit: 'kg' | 'lb',
  language: Language,
): string | null {
  if (currentWeightKg == null || targetWeightKg == null) return null;
  const diffKg = targetWeightKg - currentWeightKg;
  if (Math.abs(diffKg) < WEIGHT_DIFF_SAME_TOLERANCE_KG) {
    return translate(language, 'weightDiff.same');
  }
  const value = Math.abs(kgToDisplayWeight(diffKg, displayUnit)).toFixed(1);
  const key = diffKg > 0 ? 'weightDiff.above' : 'weightDiff.below';
  return translate(language, key, { value, unit: displayUnit });
}

/** 依日期+時間排序後取最新一筆體重(kg),用於「目前體重」與 BMI 計算。BMI 計算本身統一在 src/utils/bmi.ts,這裡不重複實作 */
export function latestWeightKg(weightEntries: WeightEntry[]): number | undefined {
  if (weightEntries.length === 0) return undefined;
  const sorted = [...weightEntries].sort((a, b) => (a.date + a.time).localeCompare(b.date + b.time));
  return sorted[sorted.length - 1].weightKg;
}
