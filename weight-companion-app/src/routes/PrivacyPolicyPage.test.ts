import { describe, expect, it } from 'vitest';
import { LEGAL_CONTACT_EMAIL } from '../constants/legal';

/**
 * P8.1｜正式隱私政策頁。專案沒有安裝 @testing-library/react,無法在 vitest 內真的渲染頁面點擊
 * 「我的→隱私政策」觀察畫面,這裡比照 room.test.ts／editNavigation.test.ts 的作法改用原始碼掃描,
 * 鎖定路由接線／返回導頁／不顯示假 email／不殘留開發期文案這幾個關鍵行為,作為自動化回歸防呆;
 * 實際畫面(捲動、版面在 320/360/390/412px 是否溢出)仍需人工在裝置/瀏覽器上驗收。
 */
const routeSources = import.meta.glob('./*.tsx', { query: '?raw', import: 'default', eager: true }) as Record<string, string>;
const mainRoutes = import.meta.glob('./main/*.tsx', { query: '?raw', import: 'default', eager: true }) as Record<string, string>;
const appSource = import.meta.glob('../App.tsx', { query: '?raw', import: 'default', eager: true }) as Record<string, string>;

function sourceOf(files: Record<string, string>, filename: string): string {
  const entry = Object.entries(files).find(([path]) => path.endsWith(filename));
  expect(entry, `找不到來源檔案:${filename}`).toBeDefined();
  return entry![1];
}

describe('P8.1｜我的頁可進入正式隱私政策頁,不再是「內容準備中」佔位頁', () => {
  it('App.tsx 的 /me/privacy 路由指向 PrivacyPolicyPage,不再是 LegalPlaceholderPage', () => {
    const src = sourceOf(appSource, 'App.tsx');
    expect(src).toContain("<Route path=\"/me/privacy\" element={<RequireOnboarding><PrivacyPolicyPage /></RequireOnboarding>} />");
    expect(src).not.toContain('path="/me/privacy" element={<RequireOnboarding><LegalPlaceholderPage');
  });

  it('MePage 的「隱私政策」按鈕仍導向 /me/privacy(入口沿用既有位置,沒有另外新增或搬移)', () => {
    const src = sourceOf(mainRoutes, 'MePage.tsx');
    expect(src).toContain("navigate('/me/privacy')");
  });

  it('PrivacyPolicyPage 沒有引用 legal.contentPending 佔位文案', () => {
    const src = sourceOf(routeSources, 'PrivacyPolicyPage.tsx');
    expect(src).not.toContain('legal.contentPending');
  });

  it('PrivacyPolicyPage 的返回鍵導向 /me,跟其他法律/健康資訊頁(disclaimer)行為一致', () => {
    const src = sourceOf(routeSources, 'PrivacyPolicyPage.tsx');
    expect(src).toContain("onBack={() => navigate('/me')}");
  });
});

describe('P8.1｜聯絡方式不顯示虛構 email,且政策頁不殘留開發期/測試文案', () => {
  it('目前專案內尚無正式聯絡信箱(LEGAL_CONTACT_EMAIL 為 null),回報「尚缺正式聯絡信箱」而非顯示假信箱', () => {
    expect(LEGAL_CONTACT_EMAIL).toBeNull();
  });

  it('PrivacyPolicyPage 沒有寫死任何 example.com/gmail.com 之類的示意信箱字面值', () => {
    const src = sourceOf(routeSources, 'PrivacyPolicyPage.tsx');
    expect(src).not.toMatch(/@[\w.-]+\.(com|tw|org|net)/i);
  });

  it('PrivacyPolicyPage 不依賴 isPrototypeToolsEnabled 或任何 Prototype 專用開關(政策內容對所有使用者一致顯示,包含正式 production build)', () => {
    const src = sourceOf(routeSources, 'PrivacyPolicyPage.tsx');
    expect(src).not.toContain('isPrototypeToolsEnabled');
    expect(src).not.toContain('Prototype');
  });
});

describe('P8.1｜版面沿用既有 AppScaffold／card 響應式結構,沒有引入會在窄螢幕溢出的固定寬度', () => {
  it('PrivacyPolicyPage 沒有任何以 px 為單位的固定寬度 inline style(沿用 .stack／.card 的響應式版面)', () => {
    const src = sourceOf(routeSources, 'PrivacyPolicyPage.tsx');
    expect(src).not.toMatch(/width:\s*['"]?\d+px/);
  });

  it('PrivacyPolicyPage 透過共用的 AppScaffold／TopAppBar 渲染(底部導覽與返回鍵行為與其他頁一致,不是另外寫一套版面)', () => {
    const src = sourceOf(routeSources, 'PrivacyPolicyPage.tsx');
    expect(src).toContain('<AppScaffold>');
    expect(src).toContain('<TopAppBar');
  });
});
