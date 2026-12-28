import { beforeEach, describe, expect, it } from 'vitest';
import { useRewardStore } from './rewardStore';
import { useRoomStore } from './roomStore';

beforeEach(() => {
  useRewardStore.getState().resetAll();
  useRoomStore.getState().resetAll();
});

describe('purchaseItem(atomic 購買:扣款 + 加入 inventory 一次完成)', () => {
  it('餘額足夠時購買成功,扣款一次並加入 inventory', () => {
    useRewardStore.setState((s) => ({ wallet: { ...s.wallet, balance: 300 } }));
    const res = useRewardStore.getState().purchaseItem('plant_small', 90);
    expect(res.ok).toBe(true);
    expect(useRewardStore.getState().wallet.balance).toBe(210);
    expect(useRoomStore.getState().inventory).toContain('plant_small');
  });

  it('13. 購買 cat_scarf(黑貓配件)成功後不會自動穿戴,catAccessoryId 維持 null', () => {
    useRewardStore.setState((s) => ({ wallet: { ...s.wallet, balance: 300 } }));
    const res = useRewardStore.getState().purchaseItem('cat_scarf', 160);
    expect(res.ok).toBe(true);
    expect(useRoomStore.getState().inventory).toContain('cat_scarf');
    expect(useRoomStore.getState().catAccessoryId).toBeNull();
  });

  it('14. cat_scarf 已擁有時不可重複購買,不重複扣款', () => {
    useRewardStore.setState((s) => ({ wallet: { ...s.wallet, balance: 400 } }));
    const first = useRewardStore.getState().purchaseItem('cat_scarf', 160);
    const second = useRewardStore.getState().purchaseItem('cat_scarf', 160);
    expect(first.ok).toBe(true);
    expect(second.ok).toBe(false);
    expect(second.reason).toBe('owned');
    expect(useRewardStore.getState().wallet.balance).toBe(240);
    expect(useRoomStore.getState().inventory.filter((id) => id === 'cat_scarf')).toHaveLength(1);
  });

  it('快速連點(同一 tick 內連續呼叫兩次)不會重複扣款,第二次會被擋下', () => {
    useRewardStore.setState((s) => ({ wallet: { ...s.wallet, balance: 300 } }));
    const first = useRewardStore.getState().purchaseItem('plant_small', 90);
    const second = useRewardStore.getState().purchaseItem('plant_small', 90);
    expect(first.ok).toBe(true);
    expect(second.ok).toBe(false);
    expect(second.reason).toBe('owned');
    // 只扣了一次
    expect(useRewardStore.getState().wallet.balance).toBe(210);
    expect(useRoomStore.getState().inventory.filter((id) => id === 'plant_small')).toHaveLength(1);
  });

  it('餘額不足時購買失敗,錢包與 inventory 都不改變', () => {
    useRewardStore.setState((s) => ({ wallet: { ...s.wallet, balance: 50 } }));
    const before = useRoomStore.getState().inventory.length;
    const res = useRewardStore.getState().purchaseItem('plant_small', 90);
    expect(res.ok).toBe(false);
    expect(res.reason).toBe('insufficient');
    expect(useRewardStore.getState().wallet.balance).toBe(50);
    expect(useRoomStore.getState().inventory).toHaveLength(before);
    expect(useRoomStore.getState().inventory).not.toContain('plant_small');
  });

  it('餘額不會變成負數', () => {
    useRewardStore.setState((s) => ({ wallet: { ...s.wallet, balance: 10 } }));
    useRewardStore.getState().purchaseItem('plant_small', 90);
    expect(useRewardStore.getState().wallet.balance).toBeGreaterThanOrEqual(0);
  });
});
