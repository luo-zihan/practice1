import type { Wallet } from '../types';

export const DAILY_TASK_CAP = 70;
export const INITIAL_GRANT = 100;

export function freshWallet(): Wallet {
  return {
    balance: INITIAL_GRANT,
    dailyEarnedDate: '',
    dailyEarnedAmount: 0,
    claimedTaskIds: [],
    claimedEventKeys: [],
  };
}

function resetDailyIfNeeded(wallet: Wallet, today: string): Wallet {
  if (wallet.dailyEarnedDate !== today) {
    return { ...wallet, dailyEarnedDate: today, dailyEarnedAmount: 0 };
  }
  return wallet;
}

/** 日常任務/每日狀態獎勵,受 70 枚/日上限管制,並防重複發放 */
export function grantDailyCapped(
  wallet: Wallet,
  claimId: string,
  amount: number,
  today: string
): { wallet: Wallet; granted: number; alreadyClaimed: boolean } {
  if (wallet.claimedTaskIds.includes(claimId)) {
    return { wallet, granted: 0, alreadyClaimed: true };
  }
  let w = resetDailyIfNeeded(wallet, today);
  const room = Math.max(0, DAILY_TASK_CAP - w.dailyEarnedAmount);
  const granted = Math.min(amount, room);
  w = {
    ...w,
    balance: w.balance + granted,
    dailyEarnedAmount: w.dailyEarnedAmount + granted,
    claimedTaskIds: [...w.claimedTaskIds, claimId],
  };
  return { wallet: w, granted, alreadyClaimed: false };
}

/** 撤銷已發放的每日上限內獎勵 */
export function revokeDailyCapped(wallet: Wallet, claimId: string, amount: number, today: string): Wallet {
  if (!wallet.claimedTaskIds.includes(claimId)) return wallet;
  let w = resetDailyIfNeeded(wallet, today);
  const revokeAmt = Math.min(amount, w.dailyEarnedAmount);
  return {
    ...w,
    balance: Math.max(0, w.balance - revokeAmt),
    dailyEarnedAmount: Math.max(0, w.dailyEarnedAmount - revokeAmt),
    claimedTaskIds: w.claimedTaskIds.filter((id) => id !== claimId),
  };
}

/** 依每日狀態變化調整已發放金額(可正可負),受70枚/日上限與餘額下限保護,用於每日狀態浮動獎勵 */
export function adjustDailyCapped(wallet: Wallet, delta: number, today: string): Wallet {
  let w = resetDailyIfNeeded(wallet, today);
  if (delta > 0) {
    const room = Math.max(0, DAILY_TASK_CAP - w.dailyEarnedAmount);
    const applied = Math.min(delta, room);
    return { ...w, balance: w.balance + applied, dailyEarnedAmount: w.dailyEarnedAmount + applied };
  }
  if (delta < 0) {
    const applied = Math.min(-delta, w.dailyEarnedAmount, w.balance);
    return { ...w, balance: w.balance - applied, dailyEarnedAmount: w.dailyEarnedAmount - applied };
  }
  return w;
}

/** 事件獎勵 (週報/回歸/階段/挑戰完成/成就), 不計入70枚上限, 以 eventKey 防重複 */
export function grantEvent(wallet: Wallet, eventKey: string, amount: number): { wallet: Wallet; granted: number; alreadyClaimed: boolean } {
  if (wallet.claimedEventKeys.includes(eventKey)) {
    return { wallet, granted: 0, alreadyClaimed: true };
  }
  return {
    wallet: {
      ...wallet,
      balance: wallet.balance + amount,
      claimedEventKeys: [...wallet.claimedEventKeys, eventKey],
    },
    granted: amount,
    alreadyClaimed: false,
  };
}

export function hasClaimedEvent(wallet: Wallet, eventKey: string): boolean {
  return wallet.claimedEventKeys.includes(eventKey);
}

/** 商店購買扣款,驗證餘額足夠且未擁有,避免餘額變負數 */
export function purchase(wallet: Wallet, itemId: string, price: number, ownedIds: string[]): { wallet: Wallet; ok: boolean; reason?: 'insufficient' | 'owned' } {
  if (ownedIds.includes(itemId)) return { wallet, ok: false, reason: 'owned' };
  if (wallet.balance < price) return { wallet, ok: false, reason: 'insufficient' };
  return { wallet: { ...wallet, balance: wallet.balance - price }, ok: true };
}
