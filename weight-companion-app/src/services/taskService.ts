import type { ChallengeGoalType, DailyTaskInstance, SafetyScreening, TaskRole, TaskTemplate } from '../types';
import { RECOVERY_ALLOWED_CODES, TASK_TEMPLATES } from '../data/taskTemplates';

export type DayType = 'day1' | 'return' | 'recovery' | 'normal';

export interface TaskGenContext {
  date: string;
  dayType: DayType;
  goalType: ChallengeGoalType;
  safety: SafetyScreening;
  restrictedMode: boolean;
}

/**
 * 匯出供測試直接驗證安全模式的任務過濾規則(見 taskService.test.ts),頁面/store 不應繞過
 * generateDailyTasks 另行呼叫——過輕安全模式的排除規則只集中在這裡這一個函式,不散落在 UI。
 *
 * ctx.restrictedMode 由呼叫端傳入 isRestrictedRecommendationMode() 的結果(見 utils/bmi.ts):
 * current BMI < 18.5,或既有 restrictionReason(如目標過輕已知情確認)生效時皆為 true。正式定案
 * 見 TaskTemplate.safetyTags 的說明(types/index.ts):'excludeIfRestrictedMode' 這個 tag 就是
 * 對應「不得推薦快速減重/極低熱量/禁食/補償性運動/追求快速體重下降/以燃燒熱量為目的的高壓任務」
 * 這條規則的唯一開關;沒有標這個 tag 的任務(喝水/睡眠/規律飲食/身體感受/一般生活紀錄/溫和活動/
 * 休息與恢復等)在安全模式下一律不受影響,正常推薦。目前 TASK_TEMPLATES 本身沒有任何範本屬於
 * 需要排除的類型,這個檢查是面向未來的防呆——新增任務時只要標上這個 tag 就會被安全模式自動排除。
 */
export function isAllowed(t: TaskTemplate, ctx: TaskGenContext): boolean {
  if (!t.compatibleGoals.includes(ctx.goalType)) return false;
  if (ctx.safety.fluidLimit && t.safetyTags.includes('excludeIfFluidLimit')) return false;
  if (ctx.safety.exerciseLimit && t.safetyTags.includes('excludeIfExerciseLimit')) return false;
  if (ctx.restrictedMode && t.safetyTags.includes('excludeIfRestrictedMode')) return false;
  return true;
}

function pickByRole(pool: TaskTemplate[], role: TaskRole, exclude: Set<string>, seed: number): TaskTemplate | undefined {
  const candidates = pool.filter((t) => t.roleOptions.includes(role) && !exclude.has(t.taskCode));
  if (candidates.length === 0) return undefined;
  const idx = seed % candidates.length;
  return candidates[idx];
}

function seedFromDate(date: string): number {
  let h = 0;
  for (let i = 0; i < date.length; i++) h = (h * 31 + date.charCodeAt(i)) >>> 0;
  return h;
}

function makeInstance(date: string, t: TaskTemplate, role: TaskRole, idx: number): DailyTaskInstance {
  return {
    id: `${date}_${t.taskCode}_${idx}`,
    date,
    taskCode: t.taskCode,
    role,
    difficulty: t.difficulty,
    status: 'pending',
    progress: 0,
    completionTarget: t.completionTarget ?? 1,
    rewardClaimed: false,
    rewardAmount: t.rewards.dreamToken,
    linkedRecordCategory: t.completionType === 'navigate' ? undefined : t.category,
  };
}

/** 依規則型任務池產生當日任務。同一日產生後不重抽,只在此函式呼叫一次寫入 store。 */
export function generateDailyTasks(ctx: TaskGenContext): DailyTaskInstance[] {
  const { date, dayType } = ctx;

  if (dayType === 'day1') {
    const main = TASK_TEMPLATES.find((t) => t.taskCode === 'day1_main_first_record')!;
    const side = TASK_TEMPLATES.find((t) => t.taskCode === 'day1_side_view_journey')!;
    return [makeInstance(date, main, 'main', 0), makeInstance(date, side, 'side', 1)];
  }

  if (dayType === 'return') {
    const main = TASK_TEMPLATES.find((t) => t.taskCode === 'return_main_simple_record')!;
    const side = TASK_TEMPLATES.find((t) => t.taskCode === 'return_side_confirm_schedule')!;
    return [makeInstance(date, main, 'main', 0), makeInstance(date, side, 'side', 1)];
  }

  const seed = seedFromDate(date);

  if (dayType === 'recovery') {
    const pool = TASK_TEMPLATES.filter((t) => RECOVERY_ALLOWED_CODES.includes(t.taskCode) && isAllowed(t, ctx));
    const main = pickByRole(pool, 'main', new Set(), seed) ?? pickByRole(pool, 'side', new Set(), seed);
    const list: DailyTaskInstance[] = [];
    if (main) list.push(makeInstance(date, main, 'main', 0));
    return list;
  }

  // normal day
  const pool = TASK_TEMPLATES.filter((t) => isAllowed(t, ctx) && t.category !== 'onboarding' && t.category !== 'return' && t.category !== 'review');
  const used = new Set<string>();
  const list: DailyTaskInstance[] = [];

  const mainCount = 1 + (seed % 2); // 1~2
  for (let i = 0; i < mainCount; i++) {
    const pick = pickByRole(pool, 'main', used, seed + i * 7);
    if (pick) { used.add(pick.taskCode); list.push(makeInstance(date, pick, 'main', list.length)); }
  }
  const sideCount = seed % 3; // 0~2
  for (let i = 0; i < sideCount; i++) {
    const pick = pickByRole(pool, 'side', used, seed + i * 13 + 3);
    if (pick) { used.add(pick.taskCode); list.push(makeInstance(date, pick, 'side', list.length)); }
  }
  if (list.length < 5 && seed % 5 === 0) {
    const pick = pickByRole(pool, 'extra', used, seed + 21);
    if (pick) { used.add(pick.taskCode); list.push(makeInstance(date, pick, 'extra', list.length)); }
  }

  return list.slice(0, 5);
}

export interface DayMetrics {
  food: { mealCount: number; drinkCount: number; fullnessCount: number };
  water: { entryCount: number; totalMl: number };
  activity: { sessionCount3: number; sessionCount5: number; sessionCount10: number; minutesTotal: number };
  sleep: { loggedCount: number; mainDurationMinutes: number | null };
  mood: { loggedCount: number };
  weight: { loggedCount: number };
  anyRecordCount: number;
}

export function computeDailyStatus(mainTasks: DailyTaskInstance[], hasValidActivity: boolean): 'full' | 'basic' | 'participated' | 'unrecorded' {
  const completed = mainTasks.filter((t) => t.status === 'completed').length;
  if (mainTasks.length <= 1) {
    if (completed >= 1) return 'full';
    if (hasValidActivity) return 'participated';
    return 'unrecorded';
  }
  if (completed >= 2) return 'full';
  if (completed === 1) return 'basic';
  if (hasValidActivity) return 'participated';
  return 'unrecorded';
}

export function computeTaskProgress(taskCode: string, metrics: DayMetrics): number {
  switch (taskCode) {
    case 'food_log_one_meal': return metrics.food.mealCount;
    case 'food_log_two_meals': return metrics.food.mealCount;
    case 'food_log_drink': return metrics.food.drinkCount;
    case 'food_log_fullness': return metrics.food.fullnessCount;
    case 'water_first_cup': return metrics.water.entryCount;
    case 'water_common_bottle': return metrics.water.entryCount;
    // 回傳當日累積毫升數本身(而非 0/1 旗標),搭配 resolveCompletionTarget() 解出的動態目標,
    // 首頁可直接沿用既有的「progress/target」通用顯示成「250/2000」,不需另外改 UI
    case 'water_custom_goal': return metrics.water.totalMl;
    case 'activity_walk_5': return metrics.activity.sessionCount5;
    case 'activity_walk_10': return metrics.activity.sessionCount10;
    // 標題是「伸展3分鐘」,門檻要對應到 >=3 分鐘的單次伸展,不能沿用 5 分鐘門檻的 sessionCount5
    // (那是給 walk_5 用的),否則 3~4 分鐘的伸展永遠無法完成這個任務
    case 'activity_stretch_3': return metrics.activity.sessionCount3;
    // 回傳當日累積分鐘數本身(而非 0/1 旗標),搭配上面 completionTarget 改成真正的 20,
    // 首頁可直接用既有的「progress/target」通用顯示成「10/20」,不需另外改 UI
    case 'activity_accumulate_20': return metrics.activity.minutesTotal;
    case 'sleep_log_main': return metrics.sleep.loggedCount;
    case 'mood_log_now': return metrics.mood.loggedCount;
    case 'mood_log_stress': return metrics.mood.loggedCount;
    case 'weight_log_once': return metrics.weight.loggedCount;
    case 'day1_main_first_record': return metrics.anyRecordCount;
    case 'return_main_simple_record': return metrics.anyRecordCount;
    default: return 0;
  }
}

/**
 * 「達成自訂飲水目標」的完成門檻要跟著使用者正式設定的每日飲水目標走,不能沿用任務產生當下
 * 寫死在 DailyTaskInstance 上的靜態 completionTarget(那只是任務池模板的預設值 1)。
 * 每次 recalcDate 都要重新呼叫這裡解出「當下」正確門檻,才不會用到過期或寫死的數字。
 * 其餘任務(count-based)沒有這種「目標會變動」的情況,直接沿用產生時的靜態值即可。
 */
export function resolveCompletionTarget(taskCode: string, staticCompletionTarget: number, waterGoalMl: number): number {
  if (taskCode === 'water_custom_goal') return Math.max(1, waterGoalMl);
  return staticCompletionTarget;
}
