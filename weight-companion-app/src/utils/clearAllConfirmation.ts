/** 清除全部資料第二層確認:輸入文字必須跟指定短語完全相符(去除頭尾空白)才允許執行 */
export function isClearConfirmationValid(typed: string, requiredPhrase: string): boolean {
  return typed.trim() === requiredPhrase;
}
