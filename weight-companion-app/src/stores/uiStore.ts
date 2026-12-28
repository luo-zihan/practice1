import { create } from 'zustand';
import { persist } from 'zustand/middleware';

export interface CompletedTaskInfo {
  taskId: string;
  titleKey: string;
  rewardAmount: number;
}

interface UiState {
  /**
   * 尚未被使用者關閉確認的任務完成事件。需要持久化(而非只存在單一頁面的 React state),
   * 這樣不論在哪個頁面觸發完成、之後切換路由或整個重新整理,都不會遺失待顯示的慶祝畫面;
   * 只有使用者主動關閉後才會清除,清除後也不會在重新整理時再度出現。
   */
  pendingTaskCompletions: CompletedTaskInfo[];
  announceTaskCompletions: (infos: CompletedTaskInfo[]) => void;
  clearPendingTaskCompletions: () => void;
  resetAll: () => void;
}

export const useUiStore = create<UiState>()(
  persist(
    (set, get) => ({
      pendingTaskCompletions: [],
      announceTaskCompletions: (infos) => {
        if (import.meta.env.DEV) {
          console.log('[uiStore.announceTaskCompletions] called with:', infos, 'queue length before:', get().pendingTaskCompletions.length);
        }
        if (infos.length === 0) return;
        const existingIds = new Set(get().pendingTaskCompletions.map((c) => c.taskId));
        const additions = infos.filter((c) => !existingIds.has(c.taskId));
        if (additions.length === 0) {
          if (import.meta.env.DEV) console.log('[uiStore.announceTaskCompletions] all ids already pending, no-op');
          return;
        }
        const next = [...get().pendingTaskCompletions, ...additions];
        set({ pendingTaskCompletions: next });
        if (import.meta.env.DEV) console.log('[uiStore.announceTaskCompletions] queue length after:', next.length);
      },
      clearPendingTaskCompletions: () => set({ pendingTaskCompletions: [] }),
      resetAll: () => set({ pendingTaskCompletions: [] }),
    }),
    { name: 'wca:v1:ui' }
  )
);
