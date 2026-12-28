import { useCallback, useEffect, useRef, useState } from 'react';

const DISPLAY_MS = 2200;

/** 紀錄頁／首頁通用的短暫成功提示,呼叫端自己組好完整文字(含翻譯)再傳進來,
 * 這裡只負責顯示與自動淡出,不內建任何特定情境的文案。showSaved 用 useCallback 固定參照,
 * 讓依賴它的 useEffect(例如首頁的任務完成佇列監聽)不會每次 render 都重新觸發。 */
export function useSavedToast() {
  const [message, setMessage] = useState<string | null>(null);
  const timerRef = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);

  useEffect(() => () => clearTimeout(timerRef.current), []);

  const showSaved = useCallback((message: string) => {
    setMessage(message);
    clearTimeout(timerRef.current);
    timerRef.current = setTimeout(() => setMessage(null), DISPLAY_MS);
  }, []);

  return { toastMessage: message, showSaved };
}
