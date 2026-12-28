// v2:新增身高/目前體重/目標體重 BMI 判定與過輕目標知情確認(wca:v1:safety),
// 皆為新增欄位/新 store,不影響既有 store 的既有欄位,不需要資料轉換步驟
const SCHEMA_VERSION = 2;
const PREFIX = 'wca:v1:';

/** 目前的本機資料 schema 版本,「我的」頁版本資訊與備份服務都從這裡讀,不另外寫死數字 */
export const CURRENT_DATA_SCHEMA_VERSION = SCHEMA_VERSION;

export class StorageReadError extends Error {}

export function readJSON<T>(key: string, fallback: T): T {
  try {
    const raw = localStorage.getItem(PREFIX + key);
    if (raw == null) return fallback;
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

export function writeJSON<T>(key: string, value: T): boolean {
  try {
    localStorage.setItem(PREFIX + key, JSON.stringify(value));
    return true;
  } catch {
    return false;
  }
}

export function removeKey(key: string) {
  localStorage.removeItem(PREFIX + key);
}

export function clearAllAppData() {
  const keys: string[] = [];
  for (let i = 0; i < localStorage.length; i++) {
    const k = localStorage.key(i);
    if (k && k.startsWith(PREFIX)) keys.push(k);
  }
  keys.forEach((k) => localStorage.removeItem(k));
}

export function getSchemaVersion(): number {
  return readJSON('storageSchemaVersion', 0);
}

export function setSchemaVersion() {
  writeJSON('storageSchemaVersion', SCHEMA_VERSION);
}

export function estimateStorageSizeBytes(): number {
  let total = 0;
  for (let i = 0; i < localStorage.length; i++) {
    const k = localStorage.key(i);
    if (k && k.startsWith(PREFIX)) {
      total += (localStorage.getItem(k) || '').length;
    }
  }
  return total;
}

export const STORAGE_PREFIX = PREFIX;
