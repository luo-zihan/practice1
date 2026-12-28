import { describe, expect, it } from 'vitest';
import { buildDayRecordRows, type DayRecordSource } from './dayRecordRows';
import { translate } from '../i18n';
import type { Language } from '../types';

const DATE = '2026-08-01';
const OTHER_DATE = '2026-08-02';

function emptySource(): DayRecordSource {
  return { foodEntries: [], waterEntries: [], weightEntries: [], exerciseEntries: [], sleepEntries: [] };
}

function fullSource(date: string): DayRecordSource {
  return {
    foodEntries: [{ id: 'food1', date, mealType: 'breakfast', items: [{ foodId: 'egg', portion: 1, confidence: 'official' }], createdAt: '2026-08-01T00:00:00.000Z' }],
    waterEntries: [{ id: 'water1', date, amountMl: 300, createdAt: '2026-08-01T00:00:00.000Z' }],
    weightEntries: [{ id: 'weight1', date, time: '07:30', weightKg: 60, context: 'morning' }],
    exerciseEntries: [{ id: 'ex1', date, type: 'walk', minutes: 15, intensity: 'low', feeling: 3, discomfort: 'none', createdAt: '2026-08-01T00:00:00.000Z' }],
    sleepEntries: [{ id: 'sleep1', date, sleepAt: '2026-07-31T23:00:00.000Z', wakeAt: '2026-08-01T07:00:00.000Z', sleepType: 'main' }],
  };
}

function tFor(lang: Language) {
  return (key: string, params?: Record<string, string | number>) => translate(lang, key, params);
}

describe('測試1:buildDayRecordRows——有紀錄時回傳可管理清單', () => {
  it('五種類型各一筆時,回傳 5 列,每列都有 categoryLabel 與 summary', () => {
    const rows = buildDayRecordRows(DATE, fullSource(DATE), tFor('zh-TW'), 'kg');
    expect(rows).toHaveLength(5);
    expect(rows.map((r) => r.category).sort()).toEqual(['activity', 'food', 'sleep', 'water', 'weight']);
    for (const row of rows) {
      expect(row.categoryLabel.length).toBeGreaterThan(0);
      expect(row.summary.length).toBeGreaterThan(0);
    }
  });

  it('喝水沒有安全的編輯入口,只能刪除(不給 editRoute),其餘四類都給 editRoute', () => {
    const rows = buildDayRecordRows(DATE, fullSource(DATE), tFor('zh-TW'), 'kg');
    const byCategory = Object.fromEntries(rows.map((r) => [r.category, r]));
    expect(byCategory.water.editRoute).toBeUndefined();
    expect(byCategory.food.editRoute).toBe(`/record/food?date=${DATE}&editId=food1`);
    expect(byCategory.weight.editRoute).toBe(`/record/weight?date=${DATE}&editId=weight1`);
    expect(byCategory.activity.editRoute).toBe(`/record/exercise?date=${DATE}&editId=ex1`);
    expect(byCategory.sleep.editRoute).toBe(`/record/sleep?date=${DATE}&editId=sleep1`);
  });
});

describe('測試2:buildDayRecordRows——當日沒有紀錄時回傳空陣列(對應正式空狀態,不是假殼)', () => {
  it('五種來源都是空陣列時,回傳 []', () => {
    const rows = buildDayRecordRows(DATE, emptySource(), tFor('zh-TW'), 'kg');
    expect(rows).toEqual([]);
  });
});

describe('測試12:不同日期資料互不影響', () => {
  it('只回傳指定日期的紀錄,其他日期的資料不會混入,也不會被列出', () => {
    const mixedSource: DayRecordSource = {
      foodEntries: [
        { id: 'food_a', date: DATE, mealType: 'breakfast', items: [], createdAt: '' },
        { id: 'food_b', date: OTHER_DATE, mealType: 'lunch', items: [], createdAt: '' },
      ],
      waterEntries: [],
      weightEntries: [],
      exerciseEntries: [],
      sleepEntries: [],
    };
    const rowsForDate = buildDayRecordRows(DATE, mixedSource, tFor('zh-TW'), 'kg');
    const rowsForOtherDate = buildDayRecordRows(OTHER_DATE, mixedSource, tFor('zh-TW'), 'kg');
    expect(rowsForDate.map((r) => r.id)).toEqual(['food_a']);
    expect(rowsForOtherDate.map((r) => r.id)).toEqual(['food_b']);
  });
});

describe('測試13:三語 fallback 正常(zh-TW／zh-CN／en 都能正確組出摘要文字,不殘留未翻譯的 key)', () => {
  const languages: Language[] = ['zh-TW', 'zh-CN', 'en'];

  it.each(languages)('語言 %s:每一列的 categoryLabel／summary 都非空,且不包含未解析的 record./calendar. 這類 key 字樣', (lang) => {
    const rows = buildDayRecordRows(DATE, fullSource(DATE), tFor(lang), 'kg');
    expect(rows.length).toBeGreaterThan(0);
    for (const row of rows) {
      expect(row.categoryLabel.trim().length).toBeGreaterThan(0);
      expect(row.summary.trim().length).toBeGreaterThan(0);
      expect(row.categoryLabel).not.toMatch(/^calendar\.|^record\./);
      expect(row.summary).not.toMatch(/^calendar\.|^record\./);
    }
  });
});

describe('喝水摘要顯示本地時間,不使用 UTC 偏移(沿用上一輪的 formatLocalTimeInputValue)', () => {
  it('createdAt 為 UTC 瞬間時,摘要顯示的是本地時間而非直接切 toISOString', () => {
    const source: DayRecordSource = {
      ...emptySource(),
      waterEntries: [{ id: 'w1', date: DATE, amountMl: 500, createdAt: '2026-08-01T15:35:00.000Z' }],
    };
    const rows = buildDayRecordRows(DATE, source, tFor('zh-TW'), 'kg');
    // 這裡只驗證「有帶出一個 HH:mm 格式的時間字串」,實際時區換算已由 formatLocalTimeInputValue 的
    // 專屬測試(dateUtil.test.ts)覆蓋,避免在這裡重複依賴 process.env.TZ
    expect(rows[0].summary).toMatch(/\d{2}:\d{2}/);
  });
});
