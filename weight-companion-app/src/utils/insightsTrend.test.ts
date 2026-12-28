import { describe, expect, it } from 'vitest';
import { distinctDateCount, evaluateTrendReadiness, hasAnyBodyProfileData } from './insightsTrend';

describe('evaluateTrendReadiness', () => {
  it('0 個不同日期:完全沒有資料', () => {
    const r = evaluateTrendReadiness(0, 7);
    expect(r.hasAnyData).toBe(false);
    expect(r.canShowSingleValue).toBe(false);
  });

  it('1 個不同日期:只能顯示目前值,不能顯示差異或趨勢', () => {
    const r = evaluateTrendReadiness(1, 7);
    expect(r.canShowSingleValue).toBe(true);
    expect(r.canShowSimpleDiff).toBe(false);
    expect(r.canShowPreliminaryTrend).toBe(false);
  });

  it('2 個不同日期:可顯示簡單差異,還不能顯示初步趨勢', () => {
    const r = evaluateTrendReadiness(2, 7);
    expect(r.canShowSimpleDiff).toBe(true);
    expect(r.canShowPreliminaryTrend).toBe(false);
  });

  it('3 個不同日期:可顯示初步趨勢', () => {
    const r = evaluateTrendReadiness(3, 7);
    expect(r.canShowPreliminaryTrend).toBe(true);
  });

  it('7 日平均需要該視窗內至少 4 個不同日期,且視窗剛好是 7 天', () => {
    expect(evaluateTrendReadiness(3, 7).canShowSevenDayAverage).toBe(false);
    expect(evaluateTrendReadiness(4, 7).canShowSevenDayAverage).toBe(true);
  });

  it('30 天或全區間視窗即使有 4 個以上不同日期,也不算「7 日平均」(視窗天數不是 7)', () => {
    expect(evaluateTrendReadiness(10, 30).canShowSevenDayAverage).toBe(false);
  });

  it('不得畫假趨勢線:資料不足時 canShowPreliminaryTrend 必為 false', () => {
    expect(evaluateTrendReadiness(2, 7).canShowPreliminaryTrend).toBe(false);
    expect(evaluateTrendReadiness(1, 7).canShowPreliminaryTrend).toBe(false);
    expect(evaluateTrendReadiness(0, 7).canShowPreliminaryTrend).toBe(false);
  });
});

describe('distinctDateCount', () => {
  it('同一天多筆只算一天', () => {
    const items = [{ date: '2026-01-01' }, { date: '2026-01-01' }, { date: '2026-01-02' }];
    expect(distinctDateCount(items, (i) => i.date)).toBe(2);
  });

  it('空陣列回傳 0', () => {
    expect(distinctDateCount([], (i: { date: string }) => i.date)).toBe(0);
  });
});

describe('hasAnyBodyProfileData', () => {
  it('有 Profile BMI(身高)、沒有體重歷史時,身體頁不得視為完全無資料', () => {
    expect(hasAnyBodyProfileData(155, undefined, undefined)).toBe(true);
  });

  it('只有目前體重時也不算完全無資料', () => {
    expect(hasAnyBodyProfileData(undefined, 60, undefined)).toBe(true);
  });

  it('只有目標體重時也不算完全無資料', () => {
    expect(hasAnyBodyProfileData(undefined, undefined, 55)).toBe(true);
  });

  it('身高、目前體重、目標體重都不存在時才是真正的無資料', () => {
    expect(hasAnyBodyProfileData(undefined, undefined, undefined)).toBe(false);
  });
});
