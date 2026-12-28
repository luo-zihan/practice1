/**
 * 集中式「資料夠不夠畫趨勢」判斷,body 頁的體重趨勢與 habits 頁各分類摘要都共用同一套門檻,
 * 不在各頁各自定義,避免兩處標準不一致。門檻沿用既有分析頁的規則:
 * 1 個不同日期只能顯示目前值,2 個可顯示簡單差異,3 個可顯示初步趨勢,
 * 7 日平均則需要「該視窗內」至少 4 個不同日期。
 */
export interface TrendReadiness {
  distinctDays: number;
  hasAnyData: boolean;
  canShowSingleValue: boolean;
  canShowSimpleDiff: boolean;
  canShowPreliminaryTrend: boolean;
  canShowSevenDayAverage: boolean;
}

export function evaluateTrendReadiness(distinctDays: number, windowDays: number): TrendReadiness {
  return {
    distinctDays,
    hasAnyData: distinctDays > 0,
    canShowSingleValue: distinctDays >= 1,
    canShowSimpleDiff: distinctDays >= 2,
    canShowPreliminaryTrend: distinctDays >= 3,
    canShowSevenDayAverage: windowDays === 7 && distinctDays >= 4,
  };
}

/** 計算清單中出現的不同日期數(同一天多筆只算一天),dateOf 取出每筆項目的 YYYY-MM-DD */
export function distinctDateCount<T>(items: T[], dateOf: (item: T) => string): number {
  return new Set(items.map(dateOf)).size;
}

/**
 * 身體頁「是否至少有一項身體資料」的判斷,只要身高／目前體重／目標體重任一項存在就不算完全無資料——
 * 沒有體重歷史(0 或 1 筆紀錄)不等於沒有資料,只是還不足以畫趨勢。
 */
export function hasAnyBodyProfileData(heightCm?: number, currentWeightKg?: number, targetWeightKg?: number): boolean {
  return heightCm != null || currentWeightKg != null || targetWeightKg != null;
}
