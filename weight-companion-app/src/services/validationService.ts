/** 檢查各 zustand persist 寫入的 localStorage 內容是否為合法 JSON,若損毀回報但不靜默清除 */
const PERSIST_KEYS = [
  'wca:v1:user', 'wca:v1:settings', 'wca:v1:challenge', 'wca:v1:tasks',
  'wca:v1:records', 'wca:v1:wallet', 'wca:v1:room', 'wca:v1:prototype', 'wca:v1:ui', 'wca:v1:safety',
];

export function checkLocalDataIntegrity(): { ok: boolean; brokenKeys: string[] } {
  const brokenKeys: string[] = [];
  for (const key of PERSIST_KEYS) {
    const raw = localStorage.getItem(key);
    if (raw == null) continue;
    try {
      JSON.parse(raw);
    } catch {
      brokenKeys.push(key);
    }
  }
  return { ok: brokenKeys.length === 0, brokenKeys };
}

export function repairBrokenKeys(brokenKeys: string[]) {
  brokenKeys.forEach((k) => localStorage.removeItem(k));
}

export function resetAllLocalData() {
  PERSIST_KEYS.forEach((k) => localStorage.removeItem(k));
}
