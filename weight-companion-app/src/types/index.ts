// 核心型別定義 (Prototype)

export type Language = 'zh-TW' | 'zh-CN' | 'en';
export type ThemeMode = 'light' | 'dark' | 'system';
export type UnitWeight = 'kg' | 'lb';
export type CatTone = 'gentle' | 'coach' | 'energetic' | 'quiet';

export type StageKey =
  | 'launch'
  | 'adapt'
  | 'stabilize'
  | 'breakthrough'
  | 'reinforce'
  | 'maintain';

export interface StageDefinition {
  key: StageKey;
  ratio: number;
  days: number;
  startDay: number; // 1-indexed
  endDay: number;
}

export type ChallengeStatus = 'active' | 'paused' | 'completed' | 'abandoned';

export type ChallengeGoalType = 'weight' | 'habit' | 'both';

export type SetupMode = 'quick' | 'full';

export interface SafetyScreening {
  exerciseLimit: boolean;
  fluidLimit: boolean;
  eatingConcern: boolean;
  pregnancyOrNursing: boolean;
  professionalGuidance: boolean;
  unsure: boolean;
  preferNotToSay: boolean;
}

/**
 * 推薦模式受限的個別原因,拆成陣列而非單一 boolean,這樣「過輕目標」單一原因解除時
 * 不會連帶清掉使用者原本的液體/運動限制等其他安全設定。
 */
export type RestrictionReason = 'underweight_target' | 'liquid_restriction' | 'exercise_restriction' | 'other_health_constraint';

export interface Challenge {
  id: string;
  status: ChallengeStatus;
  createdAt: string;
  durationDays: number;
  goalType: ChallengeGoalType;
  targetWeightKg?: number;
  startWeightKg?: number;
  setupMode: SetupMode;
  difficulty: 'gentle' | 'normal' | 'active';
  catTone: CatTone;
  stages: StageDefinition[];
  currentDay: number; // 挑戰Day, 1-indexed, 暫停時不前進
  /** 本地日期(YYYY-MM-DD),Day 1 對應的日期,currentDay 一律由此推算,不使用 createdAt(ISO 時刻,轉成日期字串有時區跨日風險)。
   * 舊資料/測試 fixture 可能沒有這個欄位,一律經 challengeService.migrateChallengeStartDate() 補齊後才能拿來算 Day,不可假設一定存在 */
  startDate?: string;
  /** 所有已結束暫停期間累積的「凍結天數」總和,計算 currentDay 時要扣掉,見 challengeService.computeCurrentDay。
   * 同樣可能缺席於舊資料,讀取一律視為 ?? 0 */
  accumulatedPausedDays?: number;
  /** 推薦模式受限的原因清單,空陣列代表未受限。舊資料沒有這個欄位時一律視為空陣列,見各讀取點的 ?? [] */
  restrictionReasons: RestrictionReason[];
  safety: SafetyScreening;
  pauseState?: PauseState;
  completedAt?: string;
}

export interface PauseState {
  active: boolean;
  startedAt: string;
  resumeAt?: string; // 若為指定日期
  reasonNote?: string;
}

export type DailyStatus =
  | 'full'
  | 'basic'
  | 'participated'
  | 'rest'
  | 'recovery'
  | 'unrecorded'
  | 'paused';

export type TaskRole = 'main' | 'side' | 'extra';
export type TaskDifficulty = 'easy' | 'normal' | 'challenge';
export type TaskCategory =
  | 'food'
  | 'water'
  | 'activity'
  | 'sleep'
  | 'mood'
  | 'weight'
  | 'review'
  | 'onboarding'
  | 'return';

/**
 * safetyTags 目前用到的值:'excludeIfFluidLimit'／'excludeIfExerciseLimit'(既有安全篩選)、
 * 'excludeIfRestrictedMode'(過輕安全模式,見 services/taskService.ts 的 isAllowed 說明)。
 * 過輕安全模式正式定案(不得推薦):快速減重、極低熱量、禁食、補償性運動、追求快速體重下降、
 * 以燃燒熱量為目的的高壓任務——未來新增這類任務範本時,務必標上 'excludeIfRestrictedMode'。
 * 可以保留(不需要標記排除):喝水、睡眠、規律飲食、身體感受/心情紀錄、一般生活紀錄、溫和活動、
 * 休息與恢復、尋求專業意見相關提示。目前 TASK_TEMPLATES 裡的範本全部屬於「可以保留」這一類。
 */
export interface TaskTemplate {
  taskCode: string;
  category: TaskCategory;
  roleOptions: TaskRole[];
  difficulty: TaskDifficulty;
  estimatedMinutes: number;
  completionType: 'action' | 'count' | 'navigate';
  completionTarget?: number;
  rewards: { dreamToken: number };
  safetyTags: string[];
  compatibleGoals: ChallengeGoalType[];
  titleKey: string;
  descriptionKey: string;
}

export interface DailyTaskInstance {
  id: string;
  date: string; // YYYY-MM-DD
  taskCode: string;
  role: TaskRole;
  difficulty: TaskDifficulty;
  status: 'pending' | 'completed';
  progress: number;
  completionTarget: number;
  completedAt?: string;
  rewardClaimed: boolean;
  rewardAmount: number;
  linkedRecordCategory?: TaskCategory;
}

export interface DayRecordSummary {
  date: string;
  status: DailyStatus;
  challengeDay?: number;
  mainCompleted: number;
  mainTotal: number;
  hasValidActivity: boolean;
  restCreditUsed?: boolean;
  isMilestone?: boolean;
}

export interface FoodEntry {
  id: string;
  date: string;
  mealType: 'breakfast' | 'lunch' | 'dinner' | 'snack' | 'lateSnack' | 'drink' | 'custom';
  items: FoodItemEntry[];
  createdAt: string;
}

/** 食物庫中每筆食物「適用餐次」的標籤,和 FoodEntry.mealType 共用同一組詞彙(不含 custom),
 * 另加 'all' 代表不限餐次。缺少此欄位(舊資料/未標記)時一律視為 'all',見 foodDatabase.ts 的 foodMealTypesOf() */
export type FoodMealType = 'breakfast' | 'lunch' | 'dinner' | 'snack' | 'lateSnack' | 'drink' | 'all';

export interface FoodItemEntry {
  foodId: string;
  nameKey?: string;
  customName?: string;
  portion: number; // multiplier of base serving
  confidence: 'official' | 'verified' | 'community' | 'estimated' | 'private';
  calories?: number;
}

export interface WaterEntry {
  id: string;
  date: string;
  amountMl: number;
  createdAt: string;
}

export type WeightMeasureContext = 'morning' | 'afterMeal' | 'beforeSleep' | 'other';

export interface WeightEntry {
  id: string;
  date: string;
  time: string;
  weightKg: number;
  context: WeightMeasureContext;
  note?: string;
  excludedFromTrend?: boolean;
  isOutlierConfirmed?: boolean;
}

export type ExerciseType =
  | 'walk' | 'run' | 'stretch' | 'yoga' | 'strength' | 'cycle' | 'work' | 'homeWorkout' | 'other';
export type ExerciseDiscomfort =
  | 'none' | 'mildSoreness' | 'jointDiscomfort' | 'dizziness' | 'chestPain' | 'breathingDifficulty' | 'other';

export interface ExerciseEntry {
  id: string;
  date: string;
  type: ExerciseType;
  minutes: number;
  intensity: 'low' | 'medium' | 'high';
  feeling: 1 | 2 | 3 | 4 | 5;
  discomfort: ExerciseDiscomfort;
  note?: string;
  /** 選填,使用者自行輸入的步數,不做任何推算 */
  steps?: number;
  /** 選填,公里,使用者自行輸入的距離,不做任何推算 */
  distanceKm?: number;
  /** 選填,使用者自行輸入的消耗熱量,不強迫填寫也不自動估算 */
  calories?: number;
  createdAt: string;
}

export type SleepType = 'main' | 'nap';

export interface SleepEntry {
  id: string;
  date: string; // 起床日期
  sleepAt: string; // ISO datetime
  wakeAt: string; // ISO datetime
  /** 選填。舊資料一律有值(舊版必填),新資料可能沒有,讀取處一律用 != null 判斷,不強迫顯示 */
  quality?: 1 | 2 | 3 | 4 | 5;
  wokeUp?: boolean;
  wakeFeeling?: 1 | 2 | 3 | 4 | 5;
  note?: string;
  /** 選填,夜間醒來次數(次數,不是布林值) */
  awakenings?: number;
  /** 主要睡眠或小睡。沒有這個欄位的舊資料一律視為主要睡眠,見讀取處的 ?? 'main' */
  sleepType?: SleepType;
}

export type MoodTag = 'calm' | 'happy' | 'tired' | 'anxious' | 'irritable' | 'low' | 'motivated' | 'numb';

export interface MoodEntry {
  id: string;
  date: string;
  tags: MoodTag[];
  stress: 1 | 2 | 3 | 4 | 5;
  energy: 1 | 2 | 3 | 4 | 5;
  note?: string;
  createdAt: string;
}

export interface CycleEntry {
  id: string;
  startDate: string;
  endDate?: string;
  flow?: 'light' | 'medium' | 'heavy';
  pain?: 1 | 2 | 3 | 4 | 5;
  fatigue?: 1 | 2 | 3 | 4 | 5;
  headache?: boolean;
  moodNote?: string;
  note?: string;
}

export interface RecoveryDayEntry {
  date: string;
  reason: 'unwell' | 'lowEnergy' | 'cyclePain' | 'sleepLack' | 'other' | 'unspecified';
}

export interface Wallet {
  balance: number;
  dailyEarnedDate: string; // YYYY-MM-DD for daily cap tracking
  dailyEarnedAmount: number;
  claimedTaskIds: string[];
  claimedEventKeys: string[]; // e.g. weeklyReview:2026-W12, stage:launch, challengeComplete:<id>
}

export interface Purchase {
  itemId: string;
  purchasedAt: string;
  price: number;
}

export interface RoomAssetInstance {
  instanceId: string;
  assetId: string;
  x: number; // 0-100 normalized
  y: number;
  /** 使用者在房間內的縮放調整值(不是資產的原始校正比例);實際顯示倍率 = AssetDefinition.defaultScale × scale */
  scale: number;
  flipX: boolean;
  /** 使用者的小角度旋轉調整值(度);舊資料沒有這個欄位時一律視為 0,見 sanitizeRotation() */
  rotationDeg?: number;
  layer: number;
  placed: boolean;
}

export interface RestCreditState {
  available: number; // 目前可用次數 (0-2)
  totalEarned: number;
  lastAwardedAtDay: number; // 上次發放時的挑戰日
  usedDates: string[]; // 使用休息日的日期
}

export interface WeeklyReviewRecord {
  weekKey: string; // e.g. 2026-W12
  completedAt: string;
  reflection: string;
  focusNext: string;
  difficultyChoice: 'lower' | 'maintain' | 'higher';
  rewardClaimed: boolean;
}

export interface ReturnFlowState {
  pendingSince?: string; // 開始連續未記錄日期
  lastReturnEventAt?: string;
  lastReturnRewardAt?: string; // 冷卻控制
  pendingRewardDate?: string; // 已確認回歸、等待當日出現有效紀錄後才發放獎勵的日期
}

export type CravingTrigger = 'stress' | 'boredom' | 'tired' | 'social' | 'habit' | 'other';
export type CravingAction = 'ate' | 'drankWater' | 'distracted' | 'walked' | 'didNothing' | 'other';

export interface CravingEntry {
  id: string;
  date: string;
  time: string;
  intensity: 1 | 2 | 3 | 4 | 5;
  trigger: CravingTrigger;
  emotion: MoodTag;
  action: CravingAction;
  note?: string;
  createdAt: string;
}

export interface MeasurementEntry {
  id: string;
  date: string;
  time: string;
  waistCm: number;
  hipCm: number;
  bodyFatPct?: number;
  note?: string;
  createdAt: string;
}

export interface Achievement {
  id: string;
  titleKey: string;
  descriptionKey: string;
  unlockedAt?: string;
}

export type PrototypeModeKey = 'A' | 'B' | 'C' | 'D' | 'E' | 'F' | 'G' | 'H';
