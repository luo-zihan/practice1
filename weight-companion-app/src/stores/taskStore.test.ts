import { beforeEach, describe, expect, it } from 'vitest';
import { useTaskStore } from './taskStore';
import { useRecordStore } from './recordStore';
import { useRewardStore } from './rewardStore';
import type { DailyTaskInstance } from '../types';

const DATE = '2026-08-01';
const OTHER_DATE = '2026-08-02';
const WATER_GOAL_ML = 2000;

function waterCustomGoalTask(date: string): DailyTaskInstance {
  return {
    id: `${date}_water_custom_goal_0`,
    date,
    taskCode: 'water_custom_goal',
    role: 'main',
    difficulty: 'normal',
    status: 'pending',
    progress: 0,
    completionTarget: 1, // 任務產生當下的靜態預設值,recalcDate 應改用當下的每日飲水目標
    rewardClaimed: false,
    rewardAmount: 14,
    linkedRecordCategory: 'water',
  };
}

function seedSoleMainTask(date: string) {
  useTaskStore.setState((s) => ({ dailyTasks: { ...s.dailyTasks, [date]: [waterCustomGoalTask(date)] } }));
}

function taskFor(date: string) {
  return useTaskStore.getState().dailyTasks[date][0];
}

beforeEach(() => {
  useTaskStore.getState().resetAll();
  useRecordStore.getState().resetAll();
  useRewardStore.getState().resetAll();
  seedSoleMainTask(DATE);
});

describe('達成自訂飲水目標:完成判定必須依累積毫升數,不是「有紀錄就算」', () => {
  it('1. 目標 2000ml,只新增 250ml,不完成', () => {
    useRecordStore.getState().addWater(DATE, 250);
    useTaskStore.getState().recalcDate(DATE, WATER_GOAL_ML, false);
    const task = taskFor(DATE);
    expect(task.status).toBe('pending');
    expect(task.progress).toBe(250);
    expect(task.completionTarget).toBe(2000);
  });

  it('2. 累積到 1999ml,仍不完成', () => {
    useRecordStore.getState().addWater(DATE, 1000);
    useRecordStore.getState().addWater(DATE, 999);
    useTaskStore.getState().recalcDate(DATE, WATER_GOAL_ML, false);
    expect(taskFor(DATE).status).toBe('pending');
    expect(taskFor(DATE).progress).toBe(1999);
  });

  it('3. 累積到剛好 2000ml,完成', () => {
    useRecordStore.getState().addWater(DATE, 1000);
    useRecordStore.getState().addWater(DATE, 1000);
    useTaskStore.getState().recalcDate(DATE, WATER_GOAL_ML, false);
    expect(taskFor(DATE).status).toBe('completed');
  });

  it('4. 累積超過 2000ml 仍保持完成,且不重複發獎', () => {
    useRecordStore.getState().addWater(DATE, 2000);
    useTaskStore.getState().recalcDate(DATE, WATER_GOAL_ML, false);
    const balanceAfterFirstComplete = useRewardStore.getState().wallet.balance;

    useRecordStore.getState().addWater(DATE, 500);
    useTaskStore.getState().recalcDate(DATE, WATER_GOAL_ML, false);
    expect(taskFor(DATE).status).toBe('completed');
    // progress 會被夾在 completionTarget(2000)上限,累積量本身(2500ml)已透過 status/未重複發獎驗證
    expect(taskFor(DATE).progress).toBe(2000);
    expect(useRewardStore.getState().wallet.balance).toBe(balanceAfterFirstComplete);
  });

  it('5. 多筆紀錄正確加總(不是只看最後一筆或只看筆數)', () => {
    useRecordStore.getState().addWater(DATE, 250);
    useRecordStore.getState().addWater(DATE, 500);
    useRecordStore.getState().addWater(DATE, 300);
    useTaskStore.getState().recalcDate(DATE, WATER_GOAL_ML, false);
    expect(taskFor(DATE).progress).toBe(1050);
    expect(taskFor(DATE).status).toBe('pending');
  });

  it('6. 不同日期的飲水量不互相累加', () => {
    seedSoleMainTask(OTHER_DATE);
    useRecordStore.getState().addWater(DATE, 1900);
    useRecordStore.getState().addWater(OTHER_DATE, 100);
    useTaskStore.getState().recalcDate(DATE, WATER_GOAL_ML, false);
    useTaskStore.getState().recalcDate(OTHER_DATE, WATER_GOAL_ML, false);
    expect(taskFor(DATE).progress).toBe(1900);
    expect(taskFor(OTHER_DATE).progress).toBe(100);
    expect(taskFor(DATE).status).toBe('pending');
    expect(taskFor(OTHER_DATE).status).toBe('pending');
  });

  it('7(P9.1 P1 收尾正式定案). 刪除紀錄後重新計算:已達標後用既有的刪除(復原上一筆)功能移除紀錄,進度回退但已領取的星願幣不追回', () => {
    useRecordStore.getState().addWater(DATE, 2000);
    useTaskStore.getState().recalcDate(DATE, WATER_GOAL_ML, false);
    expect(taskFor(DATE).status).toBe('completed');
    const balanceWhileCompleted = useRewardStore.getState().wallet.balance;

    useRecordStore.getState().undoLastWater(DATE);
    useTaskStore.getState().recalcDate(DATE, WATER_GOAL_ML, false);
    expect(taskFor(DATE).status).toBe('pending');
    expect(taskFor(DATE).progress).toBe(0);
    expect(taskFor(DATE).rewardClaimed).toBe(true);
    expect(useRewardStore.getState().wallet.balance).toBe(balanceWhileCompleted);
  });

  it('8. 重新整理(重新掛載後再次以既有資料重算)結果仍然一致,不會重複發獎或改變狀態', () => {
    useRecordStore.getState().addWater(DATE, 2000);
    useTaskStore.getState().recalcDate(DATE, WATER_GOAL_ML, false);
    const firstRunTask = taskFor(DATE);
    const firstRunBalance = useRewardStore.getState().wallet.balance;

    // 模擬重新整理:同一份持久化資料,再重算一次
    useTaskStore.getState().recalcDate(DATE, WATER_GOAL_ML, false);
    expect(taskFor(DATE)).toEqual(firstRunTask);
    expect(useRewardStore.getState().wallet.balance).toBe(firstRunBalance);
  });

  it('9. 有喝水紀錄但未達標:當日只算「有參與」,不算飲水主線完成、也不算全部主線完成', () => {
    useRecordStore.getState().addWater(DATE, 250);
    useTaskStore.getState().recalcDate(DATE, WATER_GOAL_ML, false);
    expect(taskFor(DATE).status).toBe('pending');
    expect(useTaskStore.getState().dayStatus[DATE]).toBe('participated');
  });

  it('10. 首次達標只觸發一次獎勵發放(rewardClaimed 由 false 轉 true 僅此一次,連續達標不重複轉換)', () => {
    useRecordStore.getState().addWater(DATE, 1000);
    useTaskStore.getState().recalcDate(DATE, WATER_GOAL_ML, false);
    expect(taskFor(DATE).rewardClaimed).toBe(false);

    useRecordStore.getState().addWater(DATE, 1000);
    useTaskStore.getState().recalcDate(DATE, WATER_GOAL_ML, false);
    expect(taskFor(DATE).rewardClaimed).toBe(true);
    const balanceAfterFirstClaim = useRewardStore.getState().wallet.balance;

    useTaskStore.getState().recalcDate(DATE, WATER_GOAL_ML, false);
    expect(taskFor(DATE).rewardClaimed).toBe(true);
    expect(useRewardStore.getState().wallet.balance).toBe(balanceAfterFirstClaim);
  });
});

const FOOD_DATE = '2026-08-03';

function foodLogTwoMealsTask(date: string): DailyTaskInstance {
  return {
    id: `${date}_food_log_two_meals_0`,
    date,
    taskCode: 'food_log_two_meals',
    role: 'main',
    difficulty: 'normal',
    status: 'pending',
    progress: 0,
    completionTarget: 2,
    rewardClaimed: false,
    rewardAmount: 14,
    linkedRecordCategory: 'food',
  };
}

describe('記錄今天的兩個主要餐次:完成判定需累積到 2 個正式主餐', () => {
  beforeEach(() => {
    useTaskStore.setState((s) => ({ dailyTasks: { ...s.dailyTasks, [FOOD_DATE]: [foodLogTwoMealsTask(FOOD_DATE)] } }));
  });

  it('新增第一餐後,進度變成 1/2,不完成、不發獎勵', () => {
    useRecordStore.getState().addFood({ date: FOOD_DATE, mealType: 'breakfast', items: [] });
    useTaskStore.getState().recalcDate(FOOD_DATE, WATER_GOAL_ML, false);
    const task = taskFor(FOOD_DATE);
    expect(task.progress).toBe(1);
    expect(task.completionTarget).toBe(2);
    expect(task.status).toBe('pending');
    expect(task.rewardClaimed).toBe(false);
  });

  it('新增第二餐後,進度變成 2/2、完成,且只在這一刻(未達標→首次達標)發放一次星願幣', () => {
    useRecordStore.getState().addFood({ date: FOOD_DATE, mealType: 'breakfast', items: [] });
    useTaskStore.getState().recalcDate(FOOD_DATE, WATER_GOAL_ML, false);
    expect(taskFor(FOOD_DATE).rewardClaimed).toBe(false);
    const balanceBeforeSecondMeal = useRewardStore.getState().wallet.balance;

    useRecordStore.getState().addFood({ date: FOOD_DATE, mealType: 'lunch', items: [] });
    useTaskStore.getState().recalcDate(FOOD_DATE, WATER_GOAL_ML, false);
    const task = taskFor(FOOD_DATE);
    expect(task.progress).toBe(2);
    expect(task.status).toBe('completed');
    expect(task.rewardClaimed).toBe(true);
    expect(useRewardStore.getState().wallet.balance).toBeGreaterThan(balanceBeforeSecondMeal);
    const balanceAfterCompleting = useRewardStore.getState().wallet.balance;

    // 同一次完成不應該因為「重算」而再觸發一次獎勵(例如畫面重render/重新整理造成的重複 recalc)
    useTaskStore.getState().recalcDate(FOOD_DATE, WATER_GOAL_ML, false);
    expect(useRewardStore.getState().wallet.balance).toBe(balanceAfterCompleting);
  });

  it('再新增第三筆餐次,不會重複完成或重複發獎', () => {
    useRecordStore.getState().addFood({ date: FOOD_DATE, mealType: 'breakfast', items: [] });
    useTaskStore.getState().recalcDate(FOOD_DATE, WATER_GOAL_ML, false);
    useRecordStore.getState().addFood({ date: FOOD_DATE, mealType: 'lunch', items: [] });
    useTaskStore.getState().recalcDate(FOOD_DATE, WATER_GOAL_ML, false);
    const balanceAfterSecondMeal = useRewardStore.getState().wallet.balance;

    useRecordStore.getState().addFood({ date: FOOD_DATE, mealType: 'dinner', items: [] });
    useTaskStore.getState().recalcDate(FOOD_DATE, WATER_GOAL_ML, false);
    const task = taskFor(FOOD_DATE);
    expect(task.status).toBe('completed');
    expect(task.progress).toBe(2); // 夾在 completionTarget 上限,不會因為第三筆而異常增長
    expect(useRewardStore.getState().wallet.balance).toBe(balanceAfterSecondMeal);
  });

  it('重新整理(重新以既有持久化資料重算)後,餐次紀錄與完成狀態仍保留、不重複發獎', () => {
    useRecordStore.getState().addFood({ date: FOOD_DATE, mealType: 'breakfast', items: [] });
    useTaskStore.getState().recalcDate(FOOD_DATE, WATER_GOAL_ML, false);
    useRecordStore.getState().addFood({ date: FOOD_DATE, mealType: 'lunch', items: [] });
    useTaskStore.getState().recalcDate(FOOD_DATE, WATER_GOAL_ML, false);
    const taskAfterComplete = taskFor(FOOD_DATE);
    const balanceAfterComplete = useRewardStore.getState().wallet.balance;
    const foodEntryCountBefore = useRecordStore.getState().foodEntries.filter((f) => f.date === FOOD_DATE).length;

    // 模擬重新整理:沒有任何新操作,單純重新掛載後再重算一次
    useTaskStore.getState().recalcDate(FOOD_DATE, WATER_GOAL_ML, false);
    expect(taskFor(FOOD_DATE)).toEqual(taskAfterComplete);
    expect(useRewardStore.getState().wallet.balance).toBe(balanceAfterComplete);
    expect(useRecordStore.getState().foodEntries.filter((f) => f.date === FOOD_DATE).length).toBe(foodEntryCountBefore);
  });

  it('測試11(P9.1 P1 收尾正式定案):日曆「編輯歷史」刪除其中一餐後,進度/狀態會回退,但已領取的星願幣不追回,且刪除後重新達標不會再領一次', () => {
    useRecordStore.getState().addFood({ date: FOOD_DATE, mealType: 'breakfast', items: [] });
    const lunch = useRecordStore.getState().addFood({ date: FOOD_DATE, mealType: 'lunch', items: [] });
    useTaskStore.getState().recalcDate(FOOD_DATE, WATER_GOAL_ML, false);
    expect(taskFor(FOOD_DATE).status).toBe('completed');
    expect(taskFor(FOOD_DATE).rewardClaimed).toBe(true);
    const balanceAfterComplete = useRewardStore.getState().wallet.balance;

    // 對齊 DayRecordManager 的刪除流程:removeFood(id) + recalc(date)
    useRecordStore.getState().removeFood(lunch.id);
    useTaskStore.getState().recalcDate(FOOD_DATE, WATER_GOAL_ML, false);

    const taskAfterDelete = taskFor(FOOD_DATE);
    // 任務進度／dailyStatus 可以因為刪除紀錄而回退(正式定案第 1、2 條)
    expect(taskAfterDelete.progress).toBe(1);
    expect(taskAfterDelete.status).toBe('pending');
    // 但已經領取過的 rewardClaimed 不回退,已發放的星願幣不追回(正式定案第 3、4 條)
    expect(taskAfterDelete.rewardClaimed).toBe(true);
    expect(useRewardStore.getState().wallet.balance).toBe(balanceAfterComplete);

    // 重複呼叫 recalc(例如使用者重整或畫面重render)不會誤觸發任何收回或重複發放
    useTaskStore.getState().recalcDate(FOOD_DATE, WATER_GOAL_ML, false);
    expect(taskFor(FOOD_DATE).rewardClaimed).toBe(true);
    expect(useRewardStore.getState().wallet.balance).toBe(balanceAfterComplete);

    // 把刪掉的那一餐補回去,重新達標(第二次完成):同一任務不得因重新達標再次領獎(正式定案第 5、6 條)
    useRecordStore.getState().addFood({ date: FOOD_DATE, mealType: 'lunch', items: [] });
    useTaskStore.getState().recalcDate(FOOD_DATE, WATER_GOAL_ML, false);
    const taskAfterReAdd = taskFor(FOOD_DATE);
    expect(taskAfterReAdd.status).toBe('completed');
    expect(taskAfterReAdd.rewardClaimed).toBe(true);
    // 星願幣餘額沒有再增加,也沒有出現負數星願幣或任何追回動作
    expect(useRewardStore.getState().wallet.balance).toBe(balanceAfterComplete);
  });
});

describe('達成自訂飲水目標:每日目標一律讀取正式設定,不可硬編碼', () => {
  it('completionTarget 每次 recalc 都依當下傳入的 waterGoalMl 更新,不沿用產生任務時的靜態 1', () => {
    useRecordStore.getState().addWater(DATE, 100);
    useTaskStore.getState().recalcDate(DATE, 1500, false);
    expect(taskFor(DATE).completionTarget).toBe(1500);

    useTaskStore.getState().recalcDate(DATE, 1500, false);
    useRecordStore.getState().addWater(DATE, 1400);
    useTaskStore.getState().recalcDate(DATE, 1500, false);
    expect(taskFor(DATE).status).toBe('completed');
  });
});

const ACTIVITY_DATE = '2026-08-04';
const OTHER_ACTIVITY_DATE = '2026-08-05';

function activityAccumulateTask(date: string): DailyTaskInstance {
  return {
    id: `${date}_activity_accumulate_20_0`,
    date,
    taskCode: 'activity_accumulate_20',
    role: 'main',
    difficulty: 'challenge',
    status: 'pending',
    progress: 0,
    completionTarget: 20, // 真正的目標分鐘數,不是 0/1 旗標
    rewardClaimed: false,
    rewardAmount: 18,
    linkedRecordCategory: 'activity',
  };
}

function seedActivityMainTask(date: string) {
  useTaskStore.setState((s) => ({ dailyTasks: { ...s.dailyTasks, [date]: [activityAccumulateTask(date)] } }));
}

function activityTaskFor(date: string) {
  return useTaskStore.getState().dailyTasks[date][0];
}

describe('累積活動20分鐘:完成判定必須依累積分鐘數,不是「有紀錄就算」', () => {
  beforeEach(() => {
    seedActivityMainTask(ACTIVITY_DATE);
  });

  it('1. 新增 10 分鐘活動成功,資料正確寫入且可累加', () => {
    const entry = useRecordStore.getState().addExercise({
      date: ACTIVITY_DATE, type: 'walk', minutes: 10, intensity: 'medium', feeling: 3, discomfort: 'none',
    });
    expect(entry.minutes).toBe(10);
    expect(useRecordStore.getState().exerciseEntries.filter((e) => e.date === ACTIVITY_DATE)).toHaveLength(1);
  });

  it('2. 目標 20 分鐘,只新增 10 分鐘,不完成', () => {
    useRecordStore.getState().addExercise({ date: ACTIVITY_DATE, type: 'walk', minutes: 10, intensity: 'medium', feeling: 3, discomfort: 'none' });
    useTaskStore.getState().recalcDate(ACTIVITY_DATE, WATER_GOAL_ML, false);
    const task = activityTaskFor(ACTIVITY_DATE);
    expect(task.status).toBe('pending');
    expect(task.progress).toBe(10);
    expect(task.completionTarget).toBe(20);
  });

  it('3. 累積到 19 分鐘,仍不完成', () => {
    useRecordStore.getState().addExercise({ date: ACTIVITY_DATE, type: 'walk', minutes: 10, intensity: 'medium', feeling: 3, discomfort: 'none' });
    useRecordStore.getState().addExercise({ date: ACTIVITY_DATE, type: 'stretch', minutes: 9, intensity: 'low', feeling: 3, discomfort: 'none' });
    useTaskStore.getState().recalcDate(ACTIVITY_DATE, WATER_GOAL_ML, false);
    expect(activityTaskFor(ACTIVITY_DATE).status).toBe('pending');
    expect(activityTaskFor(ACTIVITY_DATE).progress).toBe(19);
  });

  it('4. 累積到剛好 20 分鐘,首次完成', () => {
    useRecordStore.getState().addExercise({ date: ACTIVITY_DATE, type: 'walk', minutes: 10, intensity: 'medium', feeling: 3, discomfort: 'none' });
    useRecordStore.getState().addExercise({ date: ACTIVITY_DATE, type: 'homeWorkout', minutes: 10, intensity: 'medium', feeling: 3, discomfort: 'none' });
    useTaskStore.getState().recalcDate(ACTIVITY_DATE, WATER_GOAL_ML, false);
    expect(activityTaskFor(ACTIVITY_DATE).status).toBe('completed');
    expect(activityTaskFor(ACTIVITY_DATE).rewardClaimed).toBe(true);
  });

  it('5. 超過 20 分鐘仍保持完成,且不重複發獎', () => {
    useRecordStore.getState().addExercise({ date: ACTIVITY_DATE, type: 'run', minutes: 25, intensity: 'high', feeling: 3, discomfort: 'none' });
    useTaskStore.getState().recalcDate(ACTIVITY_DATE, WATER_GOAL_ML, false);
    const balanceAfterFirstComplete = useRewardStore.getState().wallet.balance;

    useRecordStore.getState().addExercise({ date: ACTIVITY_DATE, type: 'run', minutes: 15, intensity: 'high', feeling: 3, discomfort: 'none' });
    useTaskStore.getState().recalcDate(ACTIVITY_DATE, WATER_GOAL_ML, false);
    expect(activityTaskFor(ACTIVITY_DATE).status).toBe('completed');
    expect(useRewardStore.getState().wallet.balance).toBe(balanceAfterFirstComplete);
  });

  it('6. 多筆活動正確加總(不同活動類型都可累積)', () => {
    useRecordStore.getState().addExercise({ date: ACTIVITY_DATE, type: 'walk', minutes: 5, intensity: 'medium', feeling: 3, discomfort: 'none' });
    useRecordStore.getState().addExercise({ date: ACTIVITY_DATE, type: 'stretch', minutes: 3, intensity: 'low', feeling: 3, discomfort: 'none' });
    useRecordStore.getState().addExercise({ date: ACTIVITY_DATE, type: 'strength', minutes: 4, intensity: 'high', feeling: 3, discomfort: 'none' });
    useTaskStore.getState().recalcDate(ACTIVITY_DATE, WATER_GOAL_ML, false);
    expect(activityTaskFor(ACTIVITY_DATE).progress).toBe(12);
    expect(activityTaskFor(ACTIVITY_DATE).status).toBe('pending');
  });

  it('7. 不同日期的活動分鐘數不互相累加', () => {
    seedActivityMainTask(OTHER_ACTIVITY_DATE);
    useRecordStore.getState().addExercise({ date: ACTIVITY_DATE, type: 'walk', minutes: 18, intensity: 'medium', feeling: 3, discomfort: 'none' });
    useRecordStore.getState().addExercise({ date: OTHER_ACTIVITY_DATE, type: 'walk', minutes: 2, intensity: 'medium', feeling: 3, discomfort: 'none' });
    useTaskStore.getState().recalcDate(ACTIVITY_DATE, WATER_GOAL_ML, false);
    useTaskStore.getState().recalcDate(OTHER_ACTIVITY_DATE, WATER_GOAL_ML, false);
    expect(activityTaskFor(ACTIVITY_DATE).progress).toBe(18);
    expect(activityTaskFor(OTHER_ACTIVITY_DATE).progress).toBe(2);
    expect(activityTaskFor(ACTIVITY_DATE).status).toBe('pending');
    expect(activityTaskFor(OTHER_ACTIVITY_DATE).status).toBe('pending');
  });

  it('8(P9.1 P1 收尾正式定案). 刪除紀錄後重新計算:已達標後刪除其中一筆,進度回退但已領取的星願幣不追回', () => {
    const first = useRecordStore.getState().addExercise({ date: ACTIVITY_DATE, type: 'walk', minutes: 12, intensity: 'medium', feeling: 3, discomfort: 'none' });
    useRecordStore.getState().addExercise({ date: ACTIVITY_DATE, type: 'walk', minutes: 10, intensity: 'medium', feeling: 3, discomfort: 'none' });
    useTaskStore.getState().recalcDate(ACTIVITY_DATE, WATER_GOAL_ML, false);
    expect(activityTaskFor(ACTIVITY_DATE).status).toBe('completed');
    const balanceWhileCompleted = useRewardStore.getState().wallet.balance;

    useRecordStore.getState().removeExercise(first.id);
    useTaskStore.getState().recalcDate(ACTIVITY_DATE, WATER_GOAL_ML, false);
    expect(activityTaskFor(ACTIVITY_DATE).status).toBe('pending');
    expect(activityTaskFor(ACTIVITY_DATE).progress).toBe(10);
    expect(activityTaskFor(ACTIVITY_DATE).rewardClaimed).toBe(true);
    expect(useRewardStore.getState().wallet.balance).toBe(balanceWhileCompleted);
  });

  it('9. 有活動紀錄但未達標:當日只算「有參與」,不算活動主線完成', () => {
    useRecordStore.getState().addExercise({ date: ACTIVITY_DATE, type: 'walk', minutes: 5, intensity: 'medium', feeling: 3, discomfort: 'none' });
    useTaskStore.getState().recalcDate(ACTIVITY_DATE, WATER_GOAL_ML, false);
    expect(activityTaskFor(ACTIVITY_DATE).status).toBe('pending');
    expect(useTaskStore.getState().dayStatus[ACTIVITY_DATE]).toBe('participated');
  });

  it('10. 儲存後日曆詳情可讀到活動(選填的步數/距離/備註原樣保留在同一份紀錄)', () => {
    useRecordStore.getState().addExercise({
      date: ACTIVITY_DATE, type: 'walk', minutes: 20, intensity: 'medium', feeling: 3, discomfort: 'none',
      steps: 3000, distanceKm: 2.5, note: '公園散步',
    });
    const entry = useRecordStore.getState().exerciseEntries.find((e) => e.date === ACTIVITY_DATE)!;
    expect(entry.minutes).toBe(20);
    expect(entry.steps).toBe(3000);
    expect(entry.distanceKm).toBe(2.5);
    expect(entry.note).toBe('公園散步');
  });

  it('重新整理(重新以既有持久化資料重算)後,結果仍然一致,不會重複發獎', () => {
    useRecordStore.getState().addExercise({ date: ACTIVITY_DATE, type: 'walk', minutes: 20, intensity: 'medium', feeling: 3, discomfort: 'none' });
    useTaskStore.getState().recalcDate(ACTIVITY_DATE, WATER_GOAL_ML, false);
    const firstRunTask = activityTaskFor(ACTIVITY_DATE);
    const firstRunBalance = useRewardStore.getState().wallet.balance;

    useTaskStore.getState().recalcDate(ACTIVITY_DATE, WATER_GOAL_ML, false);
    expect(activityTaskFor(ACTIVITY_DATE)).toEqual(firstRunTask);
    expect(useRewardStore.getState().wallet.balance).toBe(firstRunBalance);
  });
});

const SLEEP_DATE = '2026-08-06';
const OTHER_SLEEP_DATE = '2026-08-07';

function sleepLogMainTask(date: string): DailyTaskInstance {
  return {
    id: `${date}_sleep_log_main_0`,
    date,
    taskCode: 'sleep_log_main',
    role: 'side',
    difficulty: 'easy',
    status: 'pending',
    progress: 0,
    completionTarget: 1,
    rewardClaimed: false,
    rewardAmount: 7,
    linkedRecordCategory: 'sleep',
  };
}

function seedSleepTask(date: string) {
  useTaskStore.setState((s) => ({ dailyTasks: { ...s.dailyTasks, [date]: [sleepLogMainTask(date)] } }));
}

function sleepTaskFor(date: string) {
  return useTaskStore.getState().dailyTasks[date][0];
}

describe('記錄一次主要睡眠:只有「主要睡眠」才算數,小睡不能讓這個任務誤判完成', () => {
  beforeEach(() => {
    seedSleepTask(SLEEP_DATE);
  });

  it('只新增一筆小睡,不完成(這是本輪修正的既有 bug:原本任何睡眠紀錄都會誤判完成)', () => {
    useRecordStore.getState().addSleep({
      date: SLEEP_DATE, sleepAt: '2026-08-06T13:00', wakeAt: '2026-08-06T13:30', sleepType: 'nap',
    });
    useTaskStore.getState().recalcDate(SLEEP_DATE, WATER_GOAL_ML, false);
    expect(sleepTaskFor(SLEEP_DATE).status).toBe('pending');
  });

  it('新增一筆主要睡眠,首次完成並發獎一次', () => {
    useRecordStore.getState().addSleep({
      date: SLEEP_DATE, sleepAt: '2026-08-05T23:00', wakeAt: `${SLEEP_DATE}T07:00`, sleepType: 'main',
    });
    useTaskStore.getState().recalcDate(SLEEP_DATE, WATER_GOAL_ML, false);
    expect(sleepTaskFor(SLEEP_DATE).status).toBe('completed');
    expect(sleepTaskFor(SLEEP_DATE).rewardClaimed).toBe(true);
  });

  it('已完成後再補一筆小睡,不會重複發獎', () => {
    useRecordStore.getState().addSleep({
      date: SLEEP_DATE, sleepAt: '2026-08-05T23:00', wakeAt: `${SLEEP_DATE}T07:00`, sleepType: 'main',
    });
    useTaskStore.getState().recalcDate(SLEEP_DATE, WATER_GOAL_ML, false);
    const balanceAfterMain = useRewardStore.getState().wallet.balance;

    useRecordStore.getState().addSleep({ date: SLEEP_DATE, sleepAt: '2026-08-06T13:00', wakeAt: '2026-08-06T13:30', sleepType: 'nap' });
    useTaskStore.getState().recalcDate(SLEEP_DATE, WATER_GOAL_ML, false);
    expect(sleepTaskFor(SLEEP_DATE).status).toBe('completed');
    expect(useRewardStore.getState().wallet.balance).toBe(balanceAfterMain);
  });

  it('(P9.1 P1 收尾正式定案)刪除主要睡眠後重新計算:回到未完成,不留下過期的完成狀態,但已領取的星願幣不追回', () => {
    const main = useRecordStore.getState().addSleep({
      date: SLEEP_DATE, sleepAt: '2026-08-05T23:00', wakeAt: `${SLEEP_DATE}T07:00`, sleepType: 'main',
    });
    useTaskStore.getState().recalcDate(SLEEP_DATE, WATER_GOAL_ML, false);
    expect(sleepTaskFor(SLEEP_DATE).status).toBe('completed');
    const balanceWhileCompleted = useRewardStore.getState().wallet.balance;

    useRecordStore.getState().removeSleep(main.id);
    useTaskStore.getState().recalcDate(SLEEP_DATE, WATER_GOAL_ML, false);
    expect(sleepTaskFor(SLEEP_DATE).status).toBe('pending');
    expect(sleepTaskFor(SLEEP_DATE).rewardClaimed).toBe(true);
    expect(useRewardStore.getState().wallet.balance).toBe(balanceWhileCompleted);
  });

  it('修改(更新)主要睡眠時長後,任務進度／狀態會依最新資料重新計算', () => {
    const main = useRecordStore.getState().addSleep({
      date: SLEEP_DATE, sleepAt: '2026-08-05T23:00', wakeAt: `${SLEEP_DATE}T07:00`, sleepType: 'main',
    });
    useTaskStore.getState().recalcDate(SLEEP_DATE, WATER_GOAL_ML, false);
    expect(sleepTaskFor(SLEEP_DATE).status).toBe('completed');

    // 把主要睡眠改成小睡(等同於本輪「重複主要睡眠 -> 另存為小睡」的解法),應該要退回未完成
    useRecordStore.getState().updateSleep(main.id, { sleepType: 'nap' });
    useTaskStore.getState().recalcDate(SLEEP_DATE, WATER_GOAL_ML, false);
    expect(sleepTaskFor(SLEEP_DATE).status).toBe('pending');
  });

  it('不同日期的睡眠紀錄不互相影響', () => {
    seedSleepTask(OTHER_SLEEP_DATE);
    useRecordStore.getState().addSleep({
      date: SLEEP_DATE, sleepAt: '2026-08-05T23:00', wakeAt: `${SLEEP_DATE}T07:00`, sleepType: 'main',
    });
    useTaskStore.getState().recalcDate(SLEEP_DATE, WATER_GOAL_ML, false);
    useTaskStore.getState().recalcDate(OTHER_SLEEP_DATE, WATER_GOAL_ML, false);
    expect(sleepTaskFor(SLEEP_DATE).status).toBe('completed');
    expect(sleepTaskFor(OTHER_SLEEP_DATE).status).toBe('pending');
  });

  it('有睡眠紀錄(即使只有小睡)時,當日至少算「有參與」', () => {
    useRecordStore.getState().addSleep({
      date: SLEEP_DATE, sleepAt: '2026-08-06T13:00', wakeAt: '2026-08-06T13:30', sleepType: 'nap',
    });
    expect(useRecordStore.getState().hasValidActivityOnDate(SLEEP_DATE)).toBe(true);
  });
});
