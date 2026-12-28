import { useTaskStore } from '../stores/taskStore';
import { useSettingsStore } from '../stores/settingsStore';
import { useChallengeStore } from '../stores/challengeStore';
import { useRecordStore } from '../stores/recordStore';
import { useRewardStore } from '../stores/rewardStore';
import { useRoomStore } from '../stores/roomStore';

const RETURN_REWARD_AMOUNT = 20;

/** 依目前飲水目標與挑戰暫停狀態,重新計算指定日期的任務進度／每日狀態／獎勵;
 * 若當天是已確認的回歸日且出現有效紀錄,一併判定並發放回歸獎勵(僅一次)。 */
export function useRecalc() {
  const recalcDate = useTaskStore((s) => s.recalcDate);
  const waterGoalMl = useSettingsStore((s) => s.waterGoalMl);
  const isPaused = useChallengeStore((s) => s.challenge?.status === 'paused');
  const pendingRewardDate = useChallengeStore((s) => s.returnFlow.pendingRewardDate);

  return (date: string) => {
    recalcDate(date, waterGoalMl, isPaused);

    if (pendingRewardDate === date) {
      const hasValid = useRecordStore.getState().hasValidActivityOnDate(date);
      if (hasValid) {
        const granted = useRewardStore.getState().grantEventOnce(`return:${date}`, RETURN_REWARD_AMOUNT);
        useChallengeStore.setState((s) => ({ returnFlow: { ...s.returnFlow, pendingRewardDate: undefined } }));
        if (granted > 0) useRoomStore.getState().unlockAchievement('first_return');
      }
    }
  };
}
