import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import type { UnderweightGoalAcknowledgement } from '../utils/underweightAcknowledgement';

interface SafetyState {
  underweightAcknowledgements: UnderweightGoalAcknowledgement[];
  addUnderweightAcknowledgement: (input: Omit<UnderweightGoalAcknowledgement, 'id' | 'acknowledgedAt'>) => UnderweightGoalAcknowledgement;
  /** 目前最新一筆過輕確認紀錄(不代表對「目前這個目標」一定仍有效,有效性一律交給 isUnderweightGoalAcknowledgementValid 判斷) */
  latestAcknowledgement: () => UnderweightGoalAcknowledgement | undefined;
  resetAll: () => void;
}

const uid = () => `ack_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;

export const useSafetyStore = create<SafetyState>()(
  persist(
    (set, get) => ({
      underweightAcknowledgements: [],
      addUnderweightAcknowledgement: (input) => {
        const entry: UnderweightGoalAcknowledgement = { ...input, id: uid(), acknowledgedAt: new Date().toISOString() };
        set((s) => ({ underweightAcknowledgements: [...s.underweightAcknowledgements, entry] }));
        return entry;
      },
      latestAcknowledgement: () => {
        const list = get().underweightAcknowledgements;
        return list.length > 0 ? list[list.length - 1] : undefined;
      },
      resetAll: () => set({ underweightAcknowledgements: [] }),
    }),
    { name: 'wca:v1:safety' }
  )
);
