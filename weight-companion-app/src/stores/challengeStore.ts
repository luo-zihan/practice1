import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import type { Challenge, RestCreditState, ReturnFlowState, WeeklyReviewRecord } from '../types';
import { useRoomStore } from './roomStore';
import { computeCurrentDay, computePausedDaysForPeriod, migrateChallengeStartDate, stageForDay } from '../services/challengeService';
import { offsetDateStr, todayStr, toDateStr } from '../services/dateUtil';

interface RestCreditInternal extends RestCreditState {
  formalDayCounter: number;
}

interface ChallengeState {
  challenge: Challenge | null;
  archivedChallenges: Challenge[];
  restCredits: RestCreditInternal;
  weeklyReviews: WeeklyReviewRecord[];
  returnFlow: ReturnFlowState;
  consecutiveUnrecorded: number;

  setChallenge: (c: Challenge) => void;
  updateChallenge: (patch: Partial<Challenge>) => void;
  /** 正式的挑戰 Day／狀態同步:依真實本地日期＋累積暫停天數重算 currentDay,只在結果真的改變時才寫入 store。
   * 應在 App 啟動、進入首頁、從背景回前景、匯入備份後等時機呼叫,見各呼叫點註解 */
  syncChallengeDayWithToday: () => void;
  /** 僅供開發模式手動測試用,production build 內一律無效,不會和 syncChallengeDayWithToday 打架(見內部實作) */
  simulateNextDay: (todayStatus: 'full' | 'basic' | 'participated' | 'unrecorded' | 'rest' | 'recovery') => void;
  pauseChallenge: (mode: 'indefinite' | 'untilDate', untilDate?: string) => void;
  resumeChallenge: () => void;

  useRestCredit: (date: string) => boolean;
  undoRestCredit: (date: string) => void;

  claimWeeklyReview: (weekKey: string, reflection: string, focusNext: string, difficultyChoice: 'lower' | 'maintain' | 'higher') => boolean;
  currentWeekKey: () => string;

  markReturnHandled: () => void;
  resetConsecutiveUnrecorded: () => void;

  archiveCurrentAndClear: () => void;
  startNewChallenge: (c: Challenge) => void;
  resetAll: () => void;
}

const freshRestCredits = (): RestCreditInternal => ({
  available: 0, totalEarned: 0, lastAwardedAtDay: 0, usedDates: [], formalDayCounter: 0,
});

export const useChallengeStore = create<ChallengeState>()(
  persist(
    (set, get) => ({
      challenge: null,
      archivedChallenges: [],
      restCredits: freshRestCredits(),
      weeklyReviews: [],
      returnFlow: {},
      consecutiveUnrecorded: 0,

      setChallenge: (c) => set({ challenge: c, restCredits: freshRestCredits(), weeklyReviews: [], returnFlow: {}, consecutiveUnrecorded: 0 }),
      updateChallenge: (patch) => set((s) => (s.challenge ? { challenge: { ...s.challenge, ...patch } } : s)),

      syncChallengeDayWithToday: () => {
        const s = get();
        if (!s.challenge) return;
        const today = todayStr();

        // 補齊舊資料/測試 fixture 缺少的 startDate、accumulatedPausedDays,之後才有依據可以算 Day
        const needsMigration = !s.challenge.startDate;
        const { startDate, accumulatedPausedDays } = needsMigration
          ? migrateChallengeStartDate(s.challenge, today)
          : { startDate: s.challenge.startDate!, accumulatedPausedDays: s.challenge.accumulatedPausedDays ?? 0 };
        const migrationPatch = needsMigration ? { startDate, accumulatedPausedDays } : null;

        // 暫停/已完成/已放棄的挑戰不推進 Day,只在需要 migration 補值時才寫入
        if (s.challenge.status !== 'active') {
          if (migrationPatch) set({ challenge: { ...s.challenge, ...migrationPatch } });
          return;
        }

        const newDay = computeCurrentDay(startDate, s.challenge.durationDays, accumulatedPausedDays, today);
        const completed = newDay >= s.challenge.durationDays;
        const dayChanged = newDay !== s.challenge.currentDay;
        // 走到這裡 status 一定還是 'active'(上面已經把非 active 的情況提早 return),
        // 所以「狀態要不要變成 completed」和 completed 這個布林值本身是同一件事
        const statusChanged = completed;

        // 沒有任何變化就不寫入 store,避免無謂 re-render 或重複觸發完成回饋
        if (!dayChanged && !statusChanged && !migrationPatch) return;

        // 正式階段跨越解鎖:只在 Day 真的往前推進、且是從啟動期第一次跨到下一階段時才觸發,
        // migration 補值(dayChanged=false)、暫停中(status!=='active' 已提早 return)都不會走到這裡。
        // unlockAchievement 本身已經是「已解鎖過就不動」的冪等寫法(見 roomStore.ts),
        // 這裡的 dayChanged 判斷則確保同一天內重複呼叫、或還沒真的跨出啟動期時根本不會呼叫它
        if (dayChanged) {
          const prevStageKey = stageForDay(s.challenge.stages, s.challenge.currentDay).key;
          const nextStageKey = stageForDay(s.challenge.stages, newDay).key;
          if (prevStageKey === 'launch' && nextStageKey !== 'launch') {
            useRoomStore.getState().unlockAchievement('launch_stage_complete');
          }
        }

        set({
          challenge: {
            ...s.challenge,
            ...migrationPatch,
            currentDay: newDay,
            status: completed ? 'completed' : s.challenge.status,
            completedAt: completed ? (s.challenge.completedAt ?? new Date().toISOString()) : s.challenge.completedAt,
          },
        });
      },

      simulateNextDay: (todayStatus) => {
        if (!import.meta.env.DEV) return; // production 一律無效,不可被正式 UI 呼叫
        const s = get();
        if (!s.challenge || s.challenge.status !== 'active') return;
        const nextDay = Math.min(s.challenge.durationDays, s.challenge.currentDay + 1);
        const today = todayStr();
        const migrated = migrateChallengeStartDate(s.challenge, today);
        // 倒推 startDate,讓這次手動模擬出的 nextDay 和正式 syncChallengeDayWithToday() 用同一套公式算出來的
        // 結果一致——這樣之後(例如切換頁面觸發首頁進入同步)才不會被真實日期算出的值蓋回去,兩者不會打架
        const simulatedStartDate = offsetDateStr(-(nextDay - 1 + migrated.accumulatedPausedDays), new Date(`${today}T00:00:00`));

        let restCredits = { ...s.restCredits, formalDayCounter: s.restCredits.formalDayCounter + 1 };
        if (restCredits.formalDayCounter >= 7 && restCredits.available < 2) {
          restCredits = { ...restCredits, available: restCredits.available + 1, totalEarned: restCredits.totalEarned + 1, formalDayCounter: 0, lastAwardedAtDay: nextDay };
        } else if (restCredits.formalDayCounter >= 7) {
          restCredits = { ...restCredits, formalDayCounter: 0 };
        }

        const consecutiveUnrecorded = todayStatus === 'unrecorded' ? s.consecutiveUnrecorded + 1 : 0;
        // 連續3個正式挑戰日未記錄時標記可能中斷;標記後只由回歸流程清除,不會因單一天恢復記錄就消失
        const pendingSince = consecutiveUnrecorded >= 3 && !s.returnFlow.pendingSince
          ? new Date().toISOString()
          : s.returnFlow.pendingSince;

        const completed = nextDay >= s.challenge.durationDays;
        set({
          challenge: {
            ...s.challenge,
            currentDay: nextDay,
            startDate: simulatedStartDate,
            accumulatedPausedDays: migrated.accumulatedPausedDays,
            status: completed ? 'completed' : s.challenge.status,
            completedAt: completed ? new Date().toISOString() : s.challenge.completedAt,
          },
          restCredits,
          consecutiveUnrecorded,
          returnFlow: { ...s.returnFlow, pendingSince },
        });

        const launchStage = s.challenge.stages.find((stage) => stage.key === 'launch');
        if (launchStage && nextDay > launchStage.endDay) {
          useRoomStore.getState().unlockAchievement('launch_stage_complete');
        }
      },

      pauseChallenge: (mode, untilDate) => set((s) => (s.challenge ? {
        challenge: { ...s.challenge, status: 'paused', pauseState: { active: true, startedAt: new Date().toISOString(), resumeAt: mode === 'untilDate' ? untilDate : undefined } },
      } : s)),

      resumeChallenge: () => {
        const s = get();
        if (!s.challenge) return;
        const today = todayStr();
        const migrated = migrateChallengeStartDate(s.challenge, today);
        const pauseStartDate = s.challenge.pauseState ? toDateStr(new Date(s.challenge.pauseState.startedAt)) : today;
        const accumulatedPausedDays = migrated.accumulatedPausedDays + computePausedDaysForPeriod(pauseStartDate, today);

        set({
          challenge: {
            ...s.challenge,
            startDate: migrated.startDate,
            accumulatedPausedDays,
            status: 'active',
            pauseState: undefined,
          },
        });
        // 恢復當下立刻用正式公式重算一次 Day,確保恢復當天的 Day 和暫停前一致,隔天起才自然往前走
        get().syncChallengeDayWithToday();
      },

      useRestCredit: (date) => {
        const s = get();
        if (s.restCredits.available <= 0) return false;
        if (s.restCredits.usedDates.includes(date)) return false;
        set({ restCredits: { ...s.restCredits, available: s.restCredits.available - 1, usedDates: [...s.restCredits.usedDates, date] } });
        return true;
      },
      undoRestCredit: (date) => {
        const s = get();
        if (!s.restCredits.usedDates.includes(date)) return;
        set({ restCredits: { ...s.restCredits, available: Math.min(2, s.restCredits.available + 1), usedDates: s.restCredits.usedDates.filter((d) => d !== date) } });
      },
      currentWeekKey: () => {
        const c = get().challenge;
        if (!c) return 'W0';
        return `W${Math.ceil(c.currentDay / 7)}`;
      },
      claimWeeklyReview: (weekKey, reflection, focusNext, difficultyChoice) => {
        const s = get();
        if (s.weeklyReviews.some((w) => w.weekKey === weekKey)) return false;
        set({ weeklyReviews: [...s.weeklyReviews, { weekKey, completedAt: new Date().toISOString(), reflection, focusNext, difficultyChoice, rewardClaimed: true }] });
        return true;
      },

      markReturnHandled: () => set((s) => ({
        returnFlow: { ...s.returnFlow, lastReturnEventAt: new Date().toISOString(), pendingSince: undefined },
        consecutiveUnrecorded: 0,
      })),
      resetConsecutiveUnrecorded: () => set({ consecutiveUnrecorded: 0 }),

      archiveCurrentAndClear: () => set((s) => (s.challenge ? { archivedChallenges: [...s.archivedChallenges, s.challenge], challenge: null } : s)),
      startNewChallenge: (c) => set({ challenge: c, restCredits: freshRestCredits(), weeklyReviews: [], returnFlow: {}, consecutiveUnrecorded: 0 }),

      resetAll: () => set({ challenge: null, archivedChallenges: [], restCredits: freshRestCredits(), weeklyReviews: [], returnFlow: {}, consecutiveUnrecorded: 0 }),
    }),
    { name: 'wca:v1:challenge' }
  )
);
