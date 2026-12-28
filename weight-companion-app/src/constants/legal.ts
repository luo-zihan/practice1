/**
 * 隱私政策／使用條款頁需要的可替換設定值,集中放這裡,不寫死在 PrivacyPolicyPage.tsx／TermsPage.tsx 裡:
 * - PRIVACY_POLICY_LAST_UPDATED／TERMS_OF_USE_LAST_UPDATED:對應內容實際修改時才更動這個日期,
 *   不是每次部署自動更新,兩份文件各自獨立(不是同一天改的就要一起動)。
 * - LEGAL_CONTACT_EMAIL:隱私政策與使用條款共用同一個聯絡信箱(同一個開發者/客服窗口,沒必要
 *   拆成兩個常數各自維護)。目前專案內還沒有正式的客服/開發者聯絡信箱,故意留 null——不可以
 *   顯示假的 example@email.com 之類的佔位信箱。等有正式信箱時,把這裡改成真實字串即可,兩個頁面
 *   會自動切換成顯示信箱那個版本的文案,不需要再改頁面程式碼。
 */
export const PRIVACY_POLICY_LAST_UPDATED = '2026-08-12';
export const TERMS_OF_USE_LAST_UPDATED = '2026-08-13';
export const LEGAL_CONTACT_EMAIL: string | null = null;
