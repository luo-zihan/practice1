import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import type { Wallet } from '../types';
import { adjustDailyCapped, freshWallet, grantDailyCapped, grantEvent, purchase, revokeDailyCapped } from '../services/rewardService';
import { useRoomStore } from './roomStore';

interface RewardState {
  wallet: Wallet;
  initialized: boolean;
  ensureInitialized: () => void;
  grantTask: (claimId: string, amount: number, today: string) => number;
  revokeTask: (claimId: string, amount: number, today: string) => void;
  adjustStatusReward: (delta: number, today: string) => void;
  grantEventOnce: (eventKey: string, amount: number) => number;
  hasClaimedEventKey: (eventKey: string) => boolean;
  buy: (itemId: string, price: number, ownedIds: string[]) => { ok: boolean; reason?: 'insufficient' | 'owned' };
  /**
   * 整筆購買(扣款 + 加入 inventory)在同一個 store action 內用 getState() 讀最新狀態完成,
   * 不依賴呼叫端(畫面元件)傳進來的 inventory 快照——快速連點時,元件重render前的舊 closure
   * 拿到的 inventory 可能還沒反映上一次點擊剛加入的商品,若靠元件自己傳參數判斷「是否已擁有」
   * 就可能被繞過,造成重複扣款。這個方法自己抓最新資料,才是真正防重複的關鍵。
   */
  purchaseItem: (itemId: string, price: number) => { ok: boolean; reason?: 'insufficient' | 'owned' };
  resetAll: () => void;
}

export const useRewardStore = create<RewardState>()(
  persist(
    (set, get) => ({
      wallet: freshWallet(),
      initialized: false,
      ensureInitialized: () => {
        if (!get().initialized) set({ initialized: true });
      },
      grantTask: (claimId, amount, today) => {
        const { wallet, granted } = grantDailyCapped(get().wallet, claimId, amount, today);
        set({ wallet });
        return granted;
      },
      revokeTask: (claimId, amount, today) => {
        set({ wallet: revokeDailyCapped(get().wallet, claimId, amount, today) });
      },
      adjustStatusReward: (delta, today) => {
        set({ wallet: adjustDailyCapped(get().wallet, delta, today) });
      },
      grantEventOnce: (eventKey, amount) => {
        const { wallet, granted } = grantEvent(get().wallet, eventKey, amount);
        set({ wallet });
        return granted;
      },
      hasClaimedEventKey: (eventKey) => get().wallet.claimedEventKeys.includes(eventKey),
      buy: (itemId, price, ownedIds) => {
        const res = purchase(get().wallet, itemId, price, ownedIds);
        if (res.ok) set({ wallet: res.wallet });
        return { ok: res.ok, reason: res.reason };
      },
      purchaseItem: (itemId, price) => {
        const ownedIds = useRoomStore.getState().inventory;
        const res = purchase(get().wallet, itemId, price, ownedIds);
        if (!res.ok) return { ok: false, reason: res.reason };
        set({ wallet: res.wallet });
        useRoomStore.getState().addPurchasedOnly(itemId, price);
        return { ok: true };
      },
      resetAll: () => set({ wallet: freshWallet(), initialized: false }),
    }),
    { name: 'wca:v1:wallet' }
  )
);
