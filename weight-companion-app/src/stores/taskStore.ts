import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import type { DailyTaskInstance, DailyStatus, SafetyScreening } from '../types';
import {
  computeDailyStatus, computeTaskProgress, generateDailyTasks, resolveCompletionTarget, type DayType,
} from '../services/taskService';
import { useRecordStore } from './recordStore';
import { useRewardStore } from './rewardStore';
import { useRoomStore } from './roomStore';
import { useUiStore, type CompletedTaskInfo } from './uiStore';
import { findTemplate } from '../data/taskTemplates';

const PARTICIPATED_STATUSES: DailyStatus[] = ['full', 'basic', 'participated'];

const STATUS_REWARD: Record<Exclude<DailyStatus, 'paused'>, number> = {
  full: 15, basic: 9, participated: 5, rest: 3, recovery: 3, unrecorded: 0,
};

interface TaskState {
  dailyTasks: Record<string, DailyTaskInstance[]>;
  dayKindOverride: Record<string, 'rest' | 'recovery'>;
  dayStatus: Record<string, DailyStatus>;
  statusRewardGranted: Record<string, number>;

  ensureTasksForDate: (date: string, dayType: DayType, goalType: 'weight' | 'habit' | 'both', safety: SafetyScreening, restrictedMode: boolean) => void;
  recalcDate: (date: string, waterGoalMl: number, isPaused: boolean) => void;
  completeNavigateTask: (date: string, taskId: string, waterGoalMl: number, isPaused: boolean) => void;
  undoNavigateTask: (date: string, taskId: string, waterGoalMl: number, isPaused: boolean) => void;
  setDayKind: (date: string, kind: 'rest' | 'recovery', goalType: 'weight' | 'habit' | 'both', safety: SafetyScreening, waterGoalMl: number) => void;
  clearDayKind: (date: string, waterGoalMl: number) => void;
  getTasksForDate: (date: string) => DailyTaskInstance[];
  getStatusForDate: (date: string) => DailyStatus;
  resetAll: () => void;
}

function todayStr(date: string) {
  return date;
}

export const useTaskStore = create<TaskState>()(
  persist(
    (set, get) => ({
      dailyTasks: {},
      dayKindOverride: {},
      dayStatus: {},
      statusRewardGranted: {},

      ensureTasksForDate: (date, dayType, goalType, safety, restrictedMode) => {
        const s = get();
        if (s.dailyTasks[date]) return;
        if (s.dayKindOverride[date] === 'rest') {
          set({ dailyTasks: { ...s.dailyTasks, [date]: [] } });
          return;
        }
        const effectiveType: DayType = s.dayKindOverride[date] === 'recovery' ? 'recovery' : dayType;
        const tasks = generateDailyTasks({ date, dayType: effectiveType, goalType, safety, restrictedMode });
        set({ dailyTasks: { ...s.dailyTasks, [date]: tasks } });
      },

      recalcDate: (date, waterGoalMl, isPaused) => {
        const s = get();
        if (isPaused) {
          set({ dayStatus: { ...s.dayStatus, [date]: 'paused' } });
          return;
        }
        const tasks = s.dailyTasks[date] ?? [];
        const metrics = useRecordStore.getState().getMetricsForDate(date);
        const rewardStore = useRewardStore.getState();
        const newlyCompleted: CompletedTaskInfo[] = [];

        // 正式定案(P9.1 P1 收尾):任務進度／狀態可以因為刪除紀錄而回退成 pending、dailyStatus 可以重新計算,
        // 但「已經領取過的 rewardClaimed」與「已發放的星願幣」一律不追回——這裡只保留「尚未領過才發獎」
        // 這一個方向的分支,故意不存在相反方向的收回分支,rewardClaimed 一旦變 true 就不會再變回 false,
        // 也因此同一個任務不會因為刪除後重新達標而被「再領一次」(下面 !t.rewardClaimed 已經擋住)。
        const updated = tasks.map((t) => {
          if (!t.linkedRecordCategory) return t;
          const completionTarget = resolveCompletionTarget(t.taskCode, t.completionTarget, waterGoalMl);
          const progress = Math.min(completionTarget, computeTaskProgress(t.taskCode, metrics));
          const nowCompleted = progress >= completionTarget;
          let next = { ...t, completionTarget, progress, status: (nowCompleted ? 'completed' : 'pending') as 'pending' | 'completed' };
          if (nowCompleted && !t.rewardClaimed) {
            rewardStore.grantTask(t.id, t.rewardAmount, todayStr(date));
            next = { ...next, rewardClaimed: true };
            const template = findTemplate(t.taskCode);
            if (template) newlyCompleted.push({ taskId: t.id, titleKey: template.titleKey, rewardAmount: t.rewardAmount });
          }
          return next;
        });

        const kind = s.dayKindOverride[date];
        let status: DailyStatus;
        if (kind === 'rest') status = 'rest';
        else if (kind === 'recovery') status = 'recovery';
        else {
          const mainTasks = updated.filter((t) => t.role === 'main');
          const hasValid = useRecordStore.getState().hasValidActivityOnDate(date);
          status = computeDailyStatus(mainTasks, hasValid);
        }

        // 正式定案(P9.1 P1 收尾):dailyStatus 可以隨紀錄增減重新計算(例如刪除紀錄後從 full 退回 participated),
        // 但每日狀態獎勵一旦入帳也不追回。statusRewardGranted 因此改記錄「這天實際入帳過的最高金額」
        // (只會上升、不會下降),newAmount 只用來判斷「比之前最高金額還多發多少」;狀態退步時
        // newAmount 會小於已入帳的金額,delta 夾在 0,不會扣錢,也不會把 statusRewardGranted 往回調——
        // 之後即使狀態又回升到同一等級,也不會被誤判成「還沒發過」而重複入帳。
        const newAmount = STATUS_REWARD[status as Exclude<DailyStatus, 'paused'>] ?? 0;
        const prevGranted = s.statusRewardGranted[date] ?? 0;
        const delta = Math.max(0, newAmount - prevGranted);
        if (delta > 0) {
          useRewardStore.getState().adjustStatusReward(delta, todayStr(date));
        }

        set({
          dailyTasks: { ...s.dailyTasks, [date]: updated },
          dayStatus: { ...s.dayStatus, [date]: status },
          statusRewardGranted: { ...s.statusRewardGranted, [date]: Math.max(newAmount, prevGranted) },
        });

        if (import.meta.env.DEV) {
          console.log('[taskStore.recalcDate] newlyCompleted:', newlyCompleted.map((c) => ({ id: c.taskId, titleKey: c.titleKey, reward: c.rewardAmount })));
        }
        if (newlyCompleted.length > 0) useUiStore.getState().announceTaskCompletions(newlyCompleted);

        if (PARTICIPATED_STATUSES.includes(status)) {
          const participatedDays = Object.values({ ...s.dayStatus, [date]: status }).filter((v) => PARTICIPATED_STATUSES.includes(v)).length;
          if (participatedDays >= 7) useRoomStore.getState().unlockAchievement('seven_days_participation');
        }
      },

      completeNavigateTask: (date, taskId, waterGoalMl, isPaused) => {
        const s = get();
        const tasks = s.dailyTasks[date] ?? [];
        const newlyCompleted: CompletedTaskInfo[] = [];
        const updated = tasks.map((t) => {
          if (t.id !== taskId || t.status === 'completed') return t;
          if (!t.rewardClaimed) {
            useRewardStore.getState().grantTask(t.id, t.rewardAmount, todayStr(date));
            const template = findTemplate(t.taskCode);
            if (template) newlyCompleted.push({ taskId: t.id, titleKey: template.titleKey, rewardAmount: t.rewardAmount });
          }
          return { ...t, status: 'completed' as const, progress: t.completionTarget, rewardClaimed: true };
        });
        set({ dailyTasks: { ...s.dailyTasks, [date]: updated } });
        if (import.meta.env.DEV) {
          console.log('[taskStore.completeNavigateTask] newlyCompleted:', newlyCompleted.map((c) => ({ id: c.taskId, titleKey: c.titleKey, reward: c.rewardAmount })));
        }
        if (newlyCompleted.length > 0) useUiStore.getState().announceTaskCompletions(newlyCompleted);
        get().recalcDate(date, waterGoalMl, isPaused);
      },

      undoNavigateTask: (date, taskId, waterGoalMl, isPaused) => {
        const s = get();
        const tasks = s.dailyTasks[date] ?? [];
        // 跟 recalcDate 同一條規則:狀態可以回退成 pending,但已經領取過的 rewardClaimed／
        // 已發放的星願幣不追回,所以這裡不動 rewardClaimed、也不呼叫 revokeTask。
        const updated = tasks.map((t) => (t.id === taskId ? { ...t, status: 'pending' as const, progress: 0 } : t));
        set({ dailyTasks: { ...s.dailyTasks, [date]: updated } });
        get().recalcDate(date, waterGoalMl, isPaused);
      },

      setDayKind: (date, kind, goalType, safety, waterGoalMl) => {
        const s = get();
        const overrides = { ...s.dayKindOverride, [date]: kind };
        let tasks: DailyTaskInstance[] = [];
        if (kind === 'recovery') {
          tasks = generateDailyTasks({ date, dayType: 'recovery', goalType, safety, restrictedMode: false });
        }
        set({ dayKindOverride: overrides, dailyTasks: { ...s.dailyTasks, [date]: tasks } });
        get().recalcDate(date, waterGoalMl, false);
      },

      clearDayKind: (date, waterGoalMl) => {
        const s = get();
        const overrides = { ...s.dayKindOverride };
        delete overrides[date];
        const dailyTasks = { ...s.dailyTasks };
        delete dailyTasks[date];
        const statusRewardGranted = { ...s.statusRewardGranted };
        delete statusRewardGranted[date];
        set({ dayKindOverride: overrides, dailyTasks, statusRewardGranted });
        get().recalcDate(date, waterGoalMl, false);
      },

      getTasksForDate: (date) => get().dailyTasks[date] ?? [],
      getStatusForDate: (date) => get().dayStatus[date] ?? 'unrecorded',

      resetAll: () => set({ dailyTasks: {}, dayKindOverride: {}, dayStatus: {}, statusRewardGranted: {} }),
    }),
    { name: 'wca:v1:tasks' }
  )
);
