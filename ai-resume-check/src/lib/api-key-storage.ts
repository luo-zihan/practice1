const STORAGE_KEY = "openai_api_key";

// localStorage 在無痕模式或封鎖網站資料時可能丟錯，一律包 try/catch

export function readStoredKey(): string {
  try {
    return localStorage.getItem(STORAGE_KEY) ?? "";
  } catch {
    return "";
  }
}

/** 回傳是否成功寫入 */
export function writeStoredKey(key: string): boolean {
  try {
    localStorage.setItem(STORAGE_KEY, key);
    return true;
  } catch {
    return false;
  }
}

export function clearStoredKey() {
  try {
    localStorage.removeItem(STORAGE_KEY);
  } catch {
    // 儲存空間不可用時本來就沒有存
  }
}
