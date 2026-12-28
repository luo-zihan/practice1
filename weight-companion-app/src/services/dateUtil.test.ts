import { describe, expect, it, vi } from 'vitest';
import {
  formatLocalDateInputValue, formatLocalDateTimeInputValue, formatLocalTimeInputValue,
} from './dateUtil';

describe('formatLocalTimeInputValue(表單 <input type="time"> 預設值,一律用本地時區)', () => {
  it('測試13:台灣時區(UTC+8)不得出現 8 小時偏移——本地 23:35 不能被算成 15:35', () => {
    vi.stubEnv('TZ', 'Asia/Taipei');
    try {
      // 這個 UTC 瞬間對應台灣本地時間 2026-08-01 23:35;若誤用 toISOString().slice(11,16)
      // 會直接切出 UTC 的 "15:35",在台灣時區整整差 8 小時
      const instant = new Date('2026-08-01T15:35:00.000Z');
      expect(formatLocalTimeInputValue(instant)).toBe('23:35');
      // 明確對照:toISOString().slice(11,16) 這個舊寫法在同一個瞬間會得到錯誤的 UTC 時間,
      // 用來說明這裡修正的正是這個偏移問題,不是巧合
      expect(instant.toISOString().slice(11, 16)).toBe('15:35');
    } finally {
      vi.unstubAllEnvs();
    }
  });

  it('補零:個位數的時/分要補成兩位數', () => {
    vi.stubEnv('TZ', 'Asia/Taipei');
    try {
      const instant = new Date('2026-08-01T00:05:00.000Z'); // 台灣本地 08:05
      expect(formatLocalTimeInputValue(instant)).toBe('08:05');
    } finally {
      vi.unstubAllEnvs();
    }
  });
});

describe('formatLocalDateInputValue(表單 <input type="date"> 預設值,一律用本地時區)', () => {
  it('測試12:本地日期不受 UTC 跨日影響——台灣本地已經跨到隔天時,不能沿用 UTC 那天的日期', () => {
    vi.stubEnv('TZ', 'Asia/Taipei');
    try {
      // 這個 UTC 瞬間(08-01 16:05 UTC)對應台灣本地已經是 2026-08-02 00:05;
      // 若誤用 toISOString().slice(0, 10) 會切出錯誤的 "2026-08-01"
      const instant = new Date('2026-08-01T16:05:00.000Z');
      expect(formatLocalDateInputValue(instant)).toBe('2026-08-02');
      expect(instant.toISOString().slice(0, 10)).toBe('2026-08-01');
    } finally {
      vi.unstubAllEnvs();
    }
  });
});

describe('formatLocalDateTimeInputValue(表單 <input type="datetime-local"> 預設值)', () => {
  it('等於本地日期與本地時間用 T 組合,不經過 toISOString', () => {
    vi.stubEnv('TZ', 'Asia/Taipei');
    try {
      const instant = new Date('2026-08-01T15:35:00.000Z'); // 台灣本地 2026-08-01 23:35
      expect(formatLocalDateTimeInputValue(instant)).toBe('2026-08-01T23:35');
    } finally {
      vi.unstubAllEnvs();
    }
  });
});

// 測試15:正式表單不再直接使用 toISOString 產生本地輸入預設值——用 import.meta.glob 讀取原始碼
// 文字內容做回歸掃描(vite 原生能力,不依賴 Node 的 fs/path,避免額外的 tsconfig types 調整)。
const routeSources = import.meta.glob('../routes/**/*.tsx', { query: '?raw', import: 'default', eager: true }) as Record<string, string>;
const componentSources = import.meta.glob('../components/**/*.tsx', { query: '?raw', import: 'default', eager: true }) as Record<string, string>;

describe('測試15:正式表單不再直接使用 toISOString 產生本地輸入預設值(原始碼掃描,防止回歸)', () => {
  it('src/routes 與 src/components 下所有 .tsx 都不含 toISOString().slice(11 / toISOString().slice(0, 10) 這種本地表單時間的舊寫法', () => {
    const allSources = { ...routeSources, ...componentSources };
    const offenders = Object.entries(allSources)
      .filter(([, content]) => /toISOString\(\)\.slice\(\s*11/.test(content) || /toISOString\(\)\.slice\(\s*0,\s*10/.test(content))
      .map(([path]) => path);
    expect(offenders).toEqual([]);
  });

  it('已修正的紀錄／設定摘要頁改用集中函式 formatLocalTimeInputValue,而不是各自組字串', () => {
    const targets = [
      'record/CravingRecordPage.tsx',
      'record/MeasurementRecordPage.tsx',
      'record/WeightRecordPage.tsx',
      'onboarding/SummaryPage.tsx',
    ];
    for (const suffix of targets) {
      const entry = Object.entries(routeSources).find(([path]) => path.endsWith(suffix));
      expect(entry, `找不到來源檔案:${suffix}`).toBeDefined();
      expect(entry![1], `${suffix} 應該呼叫 formatLocalTimeInputValue()`).toContain('formatLocalTimeInputValue(');
    }
  });
});
