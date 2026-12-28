import type { TaskTemplate } from '../types';

const REWARD = {
  main: { easy: 10, normal: 14, challenge: 18 },
  side: { easy: 5, normal: 7, challenge: 9 },
  extra: { easy: 4, normal: 6, challenge: 8 },
};

function r(role: 'main' | 'side' | 'extra', difficulty: 'easy' | 'normal' | 'challenge') {
  return { dreamToken: REWARD[role][difficulty] };
}

export const TASK_TEMPLATES: TaskTemplate[] = [
  // 飲食
  {
    taskCode: 'food_log_one_meal', category: 'food', roleOptions: ['main', 'side'], difficulty: 'easy',
    estimatedMinutes: 2, completionType: 'action', completionTarget: 1, rewards: r('main', 'easy'),
    safetyTags: [], compatibleGoals: ['weight', 'habit', 'both'],
    titleKey: 'task.food_log_one_meal.title', descriptionKey: 'task.food_log_one_meal.desc',
  },
  {
    taskCode: 'food_log_two_meals', category: 'food', roleOptions: ['main'], difficulty: 'normal',
    estimatedMinutes: 4, completionType: 'count', completionTarget: 2, rewards: r('main', 'normal'),
    safetyTags: [], compatibleGoals: ['weight', 'habit', 'both'],
    titleKey: 'task.food_log_two_meals.title', descriptionKey: 'task.food_log_two_meals.desc',
  },
  {
    taskCode: 'food_log_drink', category: 'food', roleOptions: ['side', 'extra'], difficulty: 'easy',
    estimatedMinutes: 1, completionType: 'action', completionTarget: 1, rewards: r('side', 'easy'),
    safetyTags: [], compatibleGoals: ['weight', 'habit', 'both'],
    titleKey: 'task.food_log_drink.title', descriptionKey: 'task.food_log_drink.desc',
  },
  {
    taskCode: 'food_log_fullness', category: 'food', roleOptions: ['side', 'extra'], difficulty: 'easy',
    estimatedMinutes: 1, completionType: 'action', completionTarget: 1, rewards: r('side', 'easy'),
    safetyTags: [], compatibleGoals: ['weight', 'habit', 'both'],
    titleKey: 'task.food_log_fullness.title', descriptionKey: 'task.food_log_fullness.desc',
  },
  // 飲水
  {
    taskCode: 'water_first_cup', category: 'water', roleOptions: ['main', 'side'], difficulty: 'easy',
    estimatedMinutes: 1, completionType: 'action', completionTarget: 1, rewards: r('side', 'easy'),
    safetyTags: [], compatibleGoals: ['weight', 'habit', 'both'],
    titleKey: 'task.water_first_cup.title', descriptionKey: 'task.water_first_cup.desc',
  },
  {
    taskCode: 'water_custom_goal', category: 'water', roleOptions: ['main'], difficulty: 'normal',
    estimatedMinutes: 1, completionType: 'action', completionTarget: 1, rewards: r('main', 'normal'),
    safetyTags: ['excludeIfFluidLimit'], compatibleGoals: ['weight', 'habit', 'both'],
    titleKey: 'task.water_custom_goal.title', descriptionKey: 'task.water_custom_goal.desc',
  },
  {
    taskCode: 'water_common_bottle', category: 'water', roleOptions: ['side'], difficulty: 'easy',
    estimatedMinutes: 1, completionType: 'action', completionTarget: 1, rewards: r('side', 'easy'),
    safetyTags: ['excludeIfFluidLimit'], compatibleGoals: ['weight', 'habit', 'both'],
    titleKey: 'task.water_common_bottle.title', descriptionKey: 'task.water_common_bottle.desc',
  },
  // 活動
  {
    taskCode: 'activity_walk_5', category: 'activity', roleOptions: ['main', 'side'], difficulty: 'easy',
    estimatedMinutes: 5, completionType: 'action', completionTarget: 1, rewards: r('main', 'easy'),
    safetyTags: [], compatibleGoals: ['weight', 'habit', 'both'],
    titleKey: 'task.activity_walk_5.title', descriptionKey: 'task.activity_walk_5.desc',
  },
  {
    taskCode: 'activity_walk_10', category: 'activity', roleOptions: ['main'], difficulty: 'normal',
    estimatedMinutes: 10, completionType: 'action', completionTarget: 1, rewards: r('main', 'normal'),
    safetyTags: [], compatibleGoals: ['weight', 'habit', 'both'],
    titleKey: 'task.activity_walk_10.title', descriptionKey: 'task.activity_walk_10.desc',
  },
  {
    taskCode: 'activity_stretch_3', category: 'activity', roleOptions: ['side', 'extra'], difficulty: 'easy',
    estimatedMinutes: 3, completionType: 'action', completionTarget: 1, rewards: r('side', 'easy'),
    safetyTags: [], compatibleGoals: ['weight', 'habit', 'both'],
    titleKey: 'task.activity_stretch_3.title', descriptionKey: 'task.activity_stretch_3.desc',
  },
  {
    taskCode: 'activity_accumulate_20', category: 'activity', roleOptions: ['main'], difficulty: 'challenge',
    // completionTarget 是真正的門檻值(20 分鐘),不是 0/1 旗標——這樣首頁才能顯示「10/20」這種
    // 真實累積進度,搭配 computeTaskProgress 回傳當日累積分鐘數本身(見 taskService.ts)
    estimatedMinutes: 20, completionType: 'action', completionTarget: 20, rewards: r('main', 'challenge'),
    safetyTags: ['excludeIfExerciseLimit'], compatibleGoals: ['weight', 'habit', 'both'],
    titleKey: 'task.activity_accumulate_20.title', descriptionKey: 'task.activity_accumulate_20.desc',
  },
  // 睡眠
  {
    taskCode: 'sleep_log_main', category: 'sleep', roleOptions: ['side'], difficulty: 'easy',
    estimatedMinutes: 1, completionType: 'action', completionTarget: 1, rewards: r('side', 'easy'),
    safetyTags: [], compatibleGoals: ['weight', 'habit', 'both'],
    titleKey: 'task.sleep_log_main.title', descriptionKey: 'task.sleep_log_main.desc',
  },
  {
    taskCode: 'sleep_view_schedule', category: 'sleep', roleOptions: ['extra'], difficulty: 'easy',
    estimatedMinutes: 1, completionType: 'navigate', completionTarget: 1, rewards: r('extra', 'easy'),
    safetyTags: [], compatibleGoals: ['weight', 'habit', 'both'],
    titleKey: 'task.sleep_view_schedule.title', descriptionKey: 'task.sleep_view_schedule.desc',
  },
  // 心情
  {
    taskCode: 'mood_log_now', category: 'mood', roleOptions: ['side'], difficulty: 'easy',
    estimatedMinutes: 1, completionType: 'action', completionTarget: 1, rewards: r('side', 'easy'),
    safetyTags: [], compatibleGoals: ['weight', 'habit', 'both'],
    titleKey: 'task.mood_log_now.title', descriptionKey: 'task.mood_log_now.desc',
  },
  {
    taskCode: 'mood_log_stress', category: 'mood', roleOptions: ['extra'], difficulty: 'easy',
    estimatedMinutes: 1, completionType: 'action', completionTarget: 1, rewards: r('extra', 'easy'),
    safetyTags: [], compatibleGoals: ['weight', 'habit', 'both'],
    titleKey: 'task.mood_log_stress.title', descriptionKey: 'task.mood_log_stress.desc',
  },
  // 體重
  {
    taskCode: 'weight_log_once', category: 'weight', roleOptions: ['main', 'side'], difficulty: 'normal',
    estimatedMinutes: 1, completionType: 'action', completionTarget: 1, rewards: r('side', 'normal'),
    safetyTags: [], compatibleGoals: ['weight', 'both'],
    titleKey: 'task.weight_log_once.title', descriptionKey: 'task.weight_log_once.desc',
  },
  {
    taskCode: 'weight_view_trend', category: 'weight', roleOptions: ['extra'], difficulty: 'easy',
    estimatedMinutes: 1, completionType: 'navigate', completionTarget: 1, rewards: r('extra', 'easy'),
    safetyTags: [], compatibleGoals: ['weight', 'both'],
    titleKey: 'task.weight_view_trend.title', descriptionKey: 'task.weight_view_trend.desc',
  },
  // 回顧
  {
    taskCode: 'review_view_week', category: 'review', roleOptions: ['extra'], difficulty: 'easy',
    estimatedMinutes: 1, completionType: 'navigate', completionTarget: 1, rewards: r('extra', 'easy'),
    safetyTags: [], compatibleGoals: ['weight', 'habit', 'both'],
    titleKey: 'task.review_view_week.title', descriptionKey: 'task.review_view_week.desc',
  },
  {
    taskCode: 'review_complete_weekly', category: 'review', roleOptions: ['extra'], difficulty: 'normal',
    estimatedMinutes: 4, completionType: 'navigate', completionTarget: 1, rewards: r('extra', 'normal'),
    safetyTags: [], compatibleGoals: ['weight', 'habit', 'both'],
    titleKey: 'task.review_complete_weekly.title', descriptionKey: 'task.review_complete_weekly.desc',
  },
  {
    taskCode: 'review_confirm_next_week', category: 'review', roleOptions: ['extra'], difficulty: 'easy',
    estimatedMinutes: 1, completionType: 'navigate', completionTarget: 1, rewards: r('extra', 'easy'),
    safetyTags: [], compatibleGoals: ['weight', 'habit', 'both'],
    titleKey: 'task.review_confirm_next_week.title', descriptionKey: 'task.review_confirm_next_week.desc',
  },
  // Day 1 專用
  {
    taskCode: 'day1_main_first_record', category: 'onboarding', roleOptions: ['main'], difficulty: 'easy',
    estimatedMinutes: 2, completionType: 'action', completionTarget: 1, rewards: r('main', 'easy'),
    safetyTags: [], compatibleGoals: ['weight', 'habit', 'both'],
    titleKey: 'task.day1_main_first_record.title', descriptionKey: 'task.day1_main_first_record.desc',
  },
  {
    taskCode: 'day1_side_view_journey', category: 'onboarding', roleOptions: ['side'], difficulty: 'easy',
    estimatedMinutes: 1, completionType: 'navigate', completionTarget: 1, rewards: r('side', 'easy'),
    safetyTags: [], compatibleGoals: ['weight', 'habit', 'both'],
    titleKey: 'task.day1_side_view_journey.title', descriptionKey: 'task.day1_side_view_journey.desc',
  },
  // 回歸專用
  {
    taskCode: 'return_main_simple_record', category: 'return', roleOptions: ['main'], difficulty: 'easy',
    estimatedMinutes: 2, completionType: 'action', completionTarget: 1, rewards: r('main', 'easy'),
    safetyTags: [], compatibleGoals: ['weight', 'habit', 'both'],
    titleKey: 'task.return_main_simple_record.title', descriptionKey: 'task.return_main_simple_record.desc',
  },
  {
    taskCode: 'return_side_confirm_schedule', category: 'return', roleOptions: ['side'], difficulty: 'easy',
    estimatedMinutes: 1, completionType: 'navigate', completionTarget: 1, rewards: r('side', 'easy'),
    safetyTags: [], compatibleGoals: ['weight', 'habit', 'both'],
    titleKey: 'task.return_side_confirm_schedule.title', descriptionKey: 'task.return_side_confirm_schedule.desc',
  },
];

export function findTemplate(taskCode: string): TaskTemplate | undefined {
  return TASK_TEMPLATES.find((t) => t.taskCode === taskCode);
}

export const RECOVERY_ALLOWED_CODES = ['food_log_one_meal', 'water_first_cup', 'mood_log_now', 'sleep_log_main'];
