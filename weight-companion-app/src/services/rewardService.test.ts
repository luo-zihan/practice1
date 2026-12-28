import { describe, expect, it } from 'vitest';
import { freshWallet, purchase } from './rewardService';

describe('purchase', () => {
  it('已擁有的商品不可重複購買,錢包不變', () => {
    const wallet = freshWallet();
    const res = purchase(wallet, 'item_a', 100, ['item_a']);
    expect(res.ok).toBe(false);
    expect(res.reason).toBe('owned');
    expect(res.wallet).toBe(wallet);
  });

  it('餘額不足時購買失敗,不扣款', () => {
    const wallet = { ...freshWallet(), balance: 50 };
    const res = purchase(wallet, 'item_a', 100, []);
    expect(res.ok).toBe(false);
    expect(res.reason).toBe('insufficient');
    expect(res.wallet.balance).toBe(50);
  });

  it('餘額足夠且未擁有時購買成功,只扣一次', () => {
    const wallet = { ...freshWallet(), balance: 200 };
    const res = purchase(wallet, 'item_a', 100, []);
    expect(res.ok).toBe(true);
    expect(res.wallet.balance).toBe(100);
  });

  it('星願幣不可變成負數:剛好等於餘額時可購買,結果為 0 而非負數', () => {
    const wallet = { ...freshWallet(), balance: 100 };
    const res = purchase(wallet, 'item_a', 100, []);
    expect(res.ok).toBe(true);
    expect(res.wallet.balance).toBe(0);
  });

  it('連續呼叫兩次(模擬快速連點),第二次會因為第一次的 wallet/ownedIds 已更新而擋下', () => {
    const wallet = { ...freshWallet(), balance: 150 };
    const first = purchase(wallet, 'item_a', 100, []);
    expect(first.ok).toBe(true);
    // 第二次呼叫用「第一次購買後」的最新錢包與 ownedIds,而不是舊的快照
    const second = purchase(first.wallet, 'item_a', 100, ['item_a']);
    expect(second.ok).toBe(false);
    expect(second.reason).toBe('owned');
    expect(second.wallet.balance).toBe(50); // 只扣了一次
  });
});
