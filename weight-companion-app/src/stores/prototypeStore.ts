import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import type { PrototypeModeKey, SafetyScreening } from '../types';
import { useChallengeStore } from './challengeStore';
import { useTaskStore } from './taskStore';
import { useRecordStore } from './recordStore';
import { useRewardStore } from './rewardStore';
import { useRoomStore } from './roomStore';
import { useUserStore } from './userStore';
import { useSettingsStore } from './settingsStore';
import { safetyRestrictionReasons, splitStages } from '../services/challengeService';
import { offsetDateStr, todayStr } from '../services/dateUtil';
import type { DailyStatus } from '../types';

const noSafety: SafetyScreening = {
  exerciseLimit: false, fluidLimit: false, eatingConcern: false, pregnancyOrNursing: false,
  professionalGuidance: false, unsure: false, preferNotToSay: false,
};

const riskSafety: SafetyScreening = {
  ...noSafety, fluidLimit: true, exerciseLimit: true,
};

export interface FinalReportStats {
  effectiveParticipation: number;
  actionParticipation: number;
  rest: number;
  recovery: number;
  unrecorded: number;
  mainCompletionRate: number;
}

/**
 * 原型測試工具是否啟用:只在開發模式(`vite dev`/`vitest`)為 true,正式 production build
 * (`vite build`)一律為 false,讓「原型測試工具」區塊不渲染、loadFixture 不執行。
 */
export function isPrototypeToolsEnabled(): boolean {
  return import.meta.env.DEV;
}

interface PrototypeState {
  mode: PrototypeModeKey | null;
  finalReportStats: FinalReportStats | null;
  /** 「有未保存房間變更」測試情境用:RoomEditPage 掛載時若看到這個旗標為 true,
   * 會自動對草稿做一個小改動讓 dirty 立刻成立,測完就清掉,不會殘留影響下一次正常進入編輯頁 */
  pendingRoomEditSeed: boolean;
  setPendingRoomEditSeed: (v: boolean) => void;
  loadFixture: (mode: PrototypeModeKey) => void;
  clearFixture: () => void;
  /** 清除全部資料流程呼叫:把原型測試工具的殘留狀態(已載入的情境、視覺測試旗標)一併歸零 */
  resetAll: () => void;
}

function resetEverything() {
  useUserStore.getState().resetAll();
  useSettingsStore.getState().resetAll();
  useChallengeStore.getState().resetAll();
  useTaskStore.getState().resetAll();
  useRecordStore.getState().resetAll();
  useRewardStore.getState().resetAll();
  useRoomStore.getState().resetAll();
}

function baseChallenge(durationDays: number, currentDay: number, safety: SafetyScreening) {
  const stages = splitStages(durationDays);
  return {
    id: `fixture_challenge_${Date.now()}`,
    status: 'active' as const,
    createdAt: new Date().toISOString(),
    durationDays,
    goalType: 'both' as const,
    targetWeightKg: 62,
    startWeightKg: 68,
    setupMode: 'quick' as const,
    difficulty: 'normal' as const,
    catTone: 'gentle' as const,
    stages,
    currentDay,
    restrictionReasons: safetyRestrictionReasons(safety),
    safety,
  };
}

export const usePrototypeStore = create<PrototypeState>()(
  persist(
    (set) => ({
      mode: null,
      finalReportStats: null,
      pendingRoomEditSeed: false,
      setPendingRoomEditSeed: (v) => set({ pendingRoomEditSeed: v }),

      loadFixture: (mode) => {
        // 正式 production build 一律禁止載入測試情境,即使有其他呼叫路徑也不會灌入假資料或清空真實資料
        if (!isPrototypeToolsEnabled()) return;
        resetEverything();
        useUserStore.getState().completeOnboarding();
        useUserStore.getState().markFirstDataCreated();

        if (mode === 'A') {
          useChallengeStore.getState().setChallenge(baseChallenge(180, 1, noSafety));
          set({ mode, finalReportStats: null });
          return;
        }

        if (mode === 'B') {
          useChallengeStore.getState().setChallenge(baseChallenge(180, 18, noSafety));
          useRewardStore.setState((s) => ({ wallet: { ...s.wallet, balance: 326 } }));
          const statuses: DailyStatus[] = ['full', 'basic', 'participated', 'unrecorded', 'full', 'participated', 'unrecorded'];
          const dayStatusMap: Record<string, DailyStatus> = {};
          statuses.forEach((st, idx) => {
            const d = offsetDateStr(-6 + idx);
            dayStatusMap[d] = st;
          });
          useTaskStore.setState((s) => ({ dayStatus: { ...s.dayStatus, ...dayStatusMap } }));

          const today = todayStr();
          useRecordStore.getState().addFood({ date: today, mealType: 'breakfast', items: [{ foodId: 'egg', portion: 1, confidence: 'estimated' }] });
          useRecordStore.getState().addFood({ date: today, mealType: 'lunch', items: [{ foodId: 'rice', portion: 1, confidence: 'estimated' }] });
          useRecordStore.getState().addWater(today, 500);
          useRecordStore.getState().addWater(today, 750);
          useRecordStore.getState().addExercise({ date: today, type: 'walk', minutes: 20, intensity: 'medium', feeling: 4, discomfort: 'none' });
          for (let i = 0; i < 6; i++) {
            useRecordStore.getState().addWeight({ date: offsetDateStr(-3 * i), time: '08:00', weightKg: 67.5 - i * 0.3, context: 'morning' });
          }
          set({ mode, finalReportStats: null });
          return;
        }

        if (mode === 'C') {
          useChallengeStore.getState().setChallenge(baseChallenge(180, 30, noSafety));
          useChallengeStore.setState({ consecutiveUnrecorded: 5 });
          useRewardStore.setState((s) => ({ wallet: { ...s.wallet, balance: 410 } }));
          const map: Record<string, DailyStatus> = {};
          for (let i = 0; i < 5; i++) map[offsetDateStr(-i)] = 'unrecorded';
          useTaskStore.setState((s) => ({ dayStatus: { ...s.dayStatus, ...map } }));
          set({ mode, finalReportStats: null });
          return;
        }

        if (mode === 'D') {
          const stages = splitStages(180);
          useChallengeStore.getState().setChallenge({ ...baseChallenge(180, 180, noSafety), stages, status: 'completed', completedAt: new Date().toISOString() });
          useRewardStore.setState((s) => ({ wallet: { ...s.wallet, balance: 980 } }));
          set({
            mode,
            finalReportStats: {
              effectiveParticipation: 165,
              actionParticipation: 140,
              rest: 15,
              recovery: 10,
              unrecorded: 15,
              mainCompletionRate: 0.78,
            },
          });
          return;
        }

        if (mode === 'E') {
          useChallengeStore.getState().setChallenge(baseChallenge(90, 10, noSafety));
          useRecordStore.getState().addWeight({ date: offsetDateStr(-5), time: '08:00', weightKg: 65, context: 'morning' });
          useRecordStore.getState().addWeight({ date: offsetDateStr(-1), time: '08:00', weightKg: 64.8, context: 'morning' });
          useRecordStore.getState().addSleep({ date: offsetDateStr(-3), sleepAt: `${offsetDateStr(-4)}T23:30:00`, wakeAt: `${offsetDateStr(-3)}T07:00:00`, quality: 3, wokeUp: false, wakeFeeling: 3 });
          useRecordStore.getState().addSleep({ date: offsetDateStr(-2), sleepAt: `${offsetDateStr(-3)}T23:40:00`, wakeAt: `${offsetDateStr(-2)}T06:50:00`, quality: 3, wokeUp: true, wakeFeeling: 2 });
          useRecordStore.getState().addSleep({ date: offsetDateStr(-1), sleepAt: `${offsetDateStr(-2)}T23:10:00`, wakeAt: `${offsetDateStr(-1)}T07:10:00`, quality: 4, wokeUp: false, wakeFeeling: 4 });
          useRecordStore.getState().addSleep({ date: offsetDateStr(0), sleepAt: `${offsetDateStr(-1)}T23:20:00`, wakeAt: `${offsetDateStr(0)}T07:00:00`, quality: 3, wokeUp: false, wakeFeeling: 3 });
          set({ mode, finalReportStats: null });
          return;
        }

        if (mode === 'F') {
          const c = baseChallenge(60, 12, noSafety);
          useChallengeStore.getState().setChallenge({ ...c, status: 'paused', pauseState: { active: true, startedAt: new Date().toISOString() } });
          set({ mode, finalReportStats: null });
          return;
        }

        if (mode === 'G') {
          useChallengeStore.getState().setChallenge({ ...baseChallenge(90, 5, riskSafety), difficulty: 'active' });
          set({ mode, finalReportStats: null });
          return;
        }

        if (mode === 'H') {
          useChallengeStore.getState().setChallenge(baseChallenge(90, 25, noSafety));
          useRewardStore.setState((s) => ({ wallet: { ...s.wallet, balance: 50 } }));
          set({ mode, finalReportStats: null });
          return;
        }
      },

      clearFixture: () => set({ mode: null, finalReportStats: null }),

      resetAll: () => set({ mode: null, finalReportStats: null, pendingRoomEditSeed: false }),
    }),
    { name: 'wca:v1:prototype' }
  )
);
