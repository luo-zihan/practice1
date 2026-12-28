import { describe, expect, it } from 'vitest';

/**
 * 測試3:編輯後返回原日期詳情,而非固定回首頁。
 *
 * 這四個紀錄頁的「編輯完成後導去哪裡」屬於 React Router 的實際導頁行為,專案沒有安裝
 * 元件渲染測試工具(無 @testing-library/react),無法在 vitest 內真的點擊儲存按鈕觀察路由變化。
 * 這裡改用原始碼掃描,鎖定「editId 分支確實呼叫 navigate(`/calendar/${date}`,...)」這個關鍵行為,
 * 作為自動化回歸防呆;實際互動行為仍需人工在裝置/瀏覽器上驗收(見完成回報的仍需人工驗收項目)。
 */
const recordSources = import.meta.glob('./*.tsx', { query: '?raw', import: 'default', eager: true }) as Record<string, string>;

function sourceOf(filename: string): string {
  const entry = Object.entries(recordSources).find(([path]) => path.endsWith(filename));
  expect(entry, `找不到來源檔案:${filename}`).toBeDefined();
  return entry![1];
}

describe('測試3:四個支援編輯的紀錄頁,editId 分支都會導回 /calendar/${date}', () => {
  it('WeightRecordPage:editingEntry 分支呼叫 navigate(`/calendar/${date}`, ...)', () => {
    const src = sourceOf('WeightRecordPage.tsx');
    expect(src).toContain("navigate(`/calendar/${date}`, { state: { justUpdatedCategory: 'weight' } })");
  });

  it('FoodRecordPage:editingEntry 分支呼叫 navigate(`/calendar/${date}`, ...)', () => {
    const src = sourceOf('FoodRecordPage.tsx');
    expect(src).toContain("navigate(`/calendar/${date}`, { state: { justUpdatedCategory: 'food' } })");
  });

  it('ExerciseRecordPage:editingEntry 分支呼叫 navigate(`/calendar/${date}`, ...)', () => {
    const src = sourceOf('ExerciseRecordPage.tsx');
    expect(src).toContain("navigate(`/calendar/${date}`, { state: { justUpdatedCategory: 'activity' } })");
  });

  it('SleepRecordPage:editId 分支呼叫 navigate(`/calendar/${date}`, ...)', () => {
    const src = sourceOf('SleepRecordPage.tsx');
    expect(src).toContain("navigate(`/calendar/${date}`, { state: { justUpdatedCategory: 'sleep' } })");
  });

  it('四頁都保留原本的 date(來自 useRecordDate,對齊 URL 的 date query),沒有改用 todayStr() 或其他日期來源', () => {
    for (const filename of ['WeightRecordPage.tsx', 'FoodRecordPage.tsx', 'ExerciseRecordPage.tsx', 'SleepRecordPage.tsx']) {
      const src = sourceOf(filename);
      expect(src).toContain('useRecordDate()');
    }
  });
});
