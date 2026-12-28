import type { CapacitorConfig } from '@capacitor/cli';

/**
 * appId 是正式定案值(studio.pathweaver.weight180,沿用開發者 Pathweaver Studio 其他 App 的
 * 反向網域命名慣例),送出後基本上不可再改,不可用 com.example/test./demo. 這類暫定值頂替。
 * appName 沿用既有 i18n 的正式產品名稱(app.name),不是另外新造的名字。
 * webDir 指向 vite build 的輸出目錄,與 vite.config.ts 預設一致,不需要另外設定 build.outDir。
 */
const config: CapacitorConfig = {
  appId: 'studio.pathweaver.weight180',
  appName: '180天陪伴計畫',
  webDir: 'dist',
};

export default config;
