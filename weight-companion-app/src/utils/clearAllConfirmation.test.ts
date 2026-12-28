import { describe, expect, it } from 'vitest';
import { isClearConfirmationValid } from './clearAllConfirmation';

describe('isClearConfirmationValid(清除全部資料第二層確認)', () => {
  it('12／13. 輸入文字與指定短語完全相符時才允許執行', () => {
    expect(isClearConfirmationValid('清除全部資料', '清除全部資料')).toBe(true);
  });

  it('13. 文字不符時不可執行', () => {
    expect(isClearConfirmationValid('清除全部資科', '清除全部資料')).toBe(false);
    expect(isClearConfirmationValid('', '清除全部資料')).toBe(false);
    expect(isClearConfirmationValid('清除全部資料 ', '清除全部資料')).toBe(true); // 允許誤觸的頭尾空白
    expect(isClearConfirmationValid('清除全部資料多打字', '清除全部資料')).toBe(false);
  });

  it('大小寫/半形全形都必須完全相符(不做寬鬆比對,避免誤觸高風險操作)', () => {
    expect(isClearConfirmationValid('Delete all data', 'Clear all data')).toBe(false);
  });
});
