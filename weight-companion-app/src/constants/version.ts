/**
 * App 版本資訊的單一來源。這裡的 APP_VERSION 需與 package.json 的 "version" 欄位保持一致
 * (Vite 專案要在瀏覽器端直接讀 package.json 需要額外設定 resolveJsonModule/建置流程,
 * 為了不節外生枝,這裡用手動同步的常數,唯一好處是全站只有這一處字面值,不會散落多個版本字串)。
 * 資料 schema 版本沿用既有的 storageService.CURRENT_DATA_SCHEMA_VERSION,不在這裡重複定義。
 */
export const APP_VERSION = '0.9.0';

/** 備份 JSON 檔案格式版本,和資料 schema 版本是兩個獨立概念(備份檔案格式本身也可能改版) */
export const CURRENT_BACKUP_SCHEMA_VERSION = 1;
