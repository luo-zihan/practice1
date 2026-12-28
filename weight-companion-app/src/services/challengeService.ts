import type {
  Challenge, ChallengeGoalType, ChallengeStatus, RestrictionReason, SafetyScreening, SetupMode, StageDefinition, StageKey, CatTone,
} from '../types';
import { diffDaysInclusive, offsetDateStr, toDateStr } from './dateUtil';

const STAGE_ORDER: { key: StageKey; ratio: number }[] = [
  { key: 'launch', ratio: 0.15 },
  { key: 'adapt', ratio: 0.15 },
  { key: 'stabilize', ratio: 0.20 },
  { key: 'breakthrough', ratio: 0.20 },
  { key: 'reinforce', ratio: 0.20 },
  { key: 'maintain', ratio: 0.10 },
];

/** 最大餘數法分配整數天數,相同餘數時較前面的階段優先 */
export function splitStages(durationDays: number): StageDefinition[] {
  const raw = STAGE_ORDER.map((s) => durationDays * s.ratio);
  const floors = raw.map((v) => Math.floor(v));
  const used = floors.reduce((a, b) => a + b, 0);
  let remainder = durationDays - used;

  const fractional = raw.map((v, i) => ({ i, frac: v - Math.floor(v) }));
  fractional.sort((a, b) => (b.frac - a.frac) || (a.i - b.i));

  const days = [...floors];
  for (let k = 0; k < remainder; k++) {
    days[fractional[k].i] += 1;
  }

  let cursor = 1;
  return STAGE_ORDER.map((s, i) => {
    const startDay = cursor;
    const endDay = cursor + days[i] - 1;
    cursor = endDay + 1;
    return { key: s.key, ratio: s.ratio, days: days[i], startDay, endDay };
  });
}

export function stageForDay(stages: StageDefinition[], day: number): StageDefinition {
  const found = stages.find((s) => day >= s.startDay && day <= s.endDay);
  return found ?? stages[stages.length - 1];
}

// ---------------------------------------------------------------------------
// 挑戰 Day 依真實日期同步:一律以本地日期字串計算,不使用 UTC toISOString() 切字串,
// 避免台灣時區(UTC+8)在午夜前後跨日時算錯天數。
// ---------------------------------------------------------------------------

/** 兩個本地日期字串(YYYY-MM-DD)之間的整日差,b 在 a 之後為正數,a 當天本身為 0 */
function localDaysBetween(aDateStr: string, bDateStr: string): number {
  return diffDaysInclusive(aDateStr, bDateStr) - 1;
}

/**
 * 依開始日期、累積暫停天數、今天,計算正式的挑戰 Day(1-indexed,clamp 在 [1, durationDays])。
 * 開始日期在未來(今天還沒到)時安全回退為 Day 1,不會出現 0 或負數。
 */
export function computeCurrentDay(startDate: string, durationDays: number, accumulatedPausedDays: number, today: string): number {
  const elapsed = localDaysBetween(startDate, today) - accumulatedPausedDays;
  return Math.min(durationDays, Math.max(1, elapsed + 1));
}

/**
 * 給定日期是挑戰第幾天(1-indexed,不 clamp,可能小於 1 或大於 durationDays,由呼叫端自行決定要不要顯示)。
 * 一律讀已正規化的 startDate(本地日期字串),沒有 startDate 時回傳 null,不自行從 createdAt 推導。
 * 供日曆詳情頁等「查詢某一天是第幾天」的畫面使用,和 computeCurrentDay(算「今天」的正式 Day)是不同用途。
 */
export function challengeDayForDate(startDate: string | undefined, date: string): number | null {
  return startDate ? localDaysBetween(startDate, date) + 1 : null;
}

/**
 * 這次暫停(從 pauseStartDate 到 resumeDate,皆為本地日期字串)實際「凍結」的天數。
 * 暫停當天不算凍結(那天的 Day 數在暫停前已經算過了),同日暫停又恢復不倒扣任何一天。
 */
export function computePausedDaysForPeriod(pauseStartDate: string, resumeDate: string): number {
  return Math.max(0, localDaysBetween(pauseStartDate, resumeDate));
}

export interface ChallengeMigrationInput {
  startDate?: string;
  createdAt: string;
  currentDay: number;
  accumulatedPausedDays?: number;
}

export interface ChallengeMigrationResult {
  startDate: string;
  accumulatedPausedDays: number;
}

/**
 * 舊資料(或缺少 startDate 的測試 fixture)補齊 startDate／accumulatedPausedDays:
 * 1. 已有正式 startDate:直接使用。
 * 2. 沒有 startDate,但有有效 currentDay(>=1):回推 startDate = today - (currentDay - 1) 天,保留目前 Day,不讓使用者更新後突然跳回 Day 1。
 * 3. 都沒有:用 createdAt 當天的本地日期(不是 UTC 切字串);createdAt 本身不是合法日期時退回 today,currentDay 視為 1。
 * 兩種推算情況下,accumulatedPausedDays 一律視為 0(無法得知過去實際暫停過多少天,只能從此刻重新起算)。
 */
export function migrateChallengeStartDate(input: ChallengeMigrationInput, today: string): ChallengeMigrationResult {
  if (input.startDate) {
    return { startDate: input.startDate, accumulatedPausedDays: input.accumulatedPausedDays ?? 0 };
  }
  if (Number.isFinite(input.currentDay) && input.currentDay >= 1) {
    return { startDate: offsetDateStr(-(input.currentDay - 1), new Date(`${today}T00:00:00`)), accumulatedPausedDays: 0 };
  }
  const createdDate = new Date(input.createdAt);
  const startDate = Number.isFinite(createdDate.getTime()) ? toDateStr(createdDate) : today;
  return { startDate, accumulatedPausedDays: 0 };
}

export function isHighRisk(safety: SafetyScreening): boolean {
  return safety.exerciseLimit || safety.fluidLimit || safety.eatingConcern || safety.pregnancyOrNursing;
}

/** 依安全篩選結果推出限制原因清單,和 isHighRisk 用同一組欄位,只是拆成個別可追蹤的原因而非單一 boolean */
export function safetyRestrictionReasons(safety: SafetyScreening): RestrictionReason[] {
  const reasons: RestrictionReason[] = [];
  if (safety.fluidLimit) reasons.push('liquid_restriction');
  if (safety.exerciseLimit) reasons.push('exercise_restriction');
  if (safety.eatingConcern || safety.pregnancyOrNursing) reasons.push('other_health_constraint');
  return reasons;
}

export function hasActiveRestriction(reasons: RestrictionReason[] | undefined): boolean {
  return (reasons ?? []).length > 0;
}

/**
 * 修改目標體重後重新計算 restrictionReasons:只增減 'underweight_target' 這一個原因,
 * 其他既有原因(液體限制、運動限制等)原封不動——這樣過輕目標解除時才不會誤刪使用者原本的安全設定。
 */
export function withUnderweightTargetReason(reasons: RestrictionReason[], isUnderweightTarget: boolean): RestrictionReason[] {
  const set = new Set(reasons);
  if (isUnderweightTarget) set.add('underweight_target');
  else set.delete('underweight_target');
  return Array.from(set);
}

export type InterruptionSeverity = 'short' | 'medium' | 'long';

/** 依連續未記錄的正式挑戰天數,判斷是否構成可能中斷、以及嚴重程度 */
export function interruptionSeverity(consecutiveUnrecorded: number): InterruptionSeverity | null {
  if (consecutiveUnrecorded < 3) return null;
  if (consecutiveUnrecorded <= 6) return 'short';
  if (consecutiveUnrecorded <= 29) return 'medium';
  return 'long';
}

export interface CreateChallengeInput {
  durationDays: number;
  goalType: ChallengeGoalType;
  targetWeightKg?: number;
  startWeightKg?: number;
  setupMode: SetupMode;
  difficulty: 'gentle' | 'normal' | 'active';
  catTone: CatTone;
  safety: SafetyScreening;
}

export function createChallenge(input: CreateChallengeInput): Challenge {
  const stages = splitStages(input.durationDays);
  return {
    id: `challenge_${Date.now()}`,
    status: 'active' as ChallengeStatus,
    createdAt: new Date().toISOString(),
    startDate: toDateStr(new Date()),
    accumulatedPausedDays: 0,
    durationDays: input.durationDays,
    goalType: input.goalType,
    targetWeightKg: input.targetWeightKg,
    startWeightKg: input.startWeightKg,
    setupMode: input.setupMode,
    difficulty: input.difficulty,
    catTone: input.catTone,
    stages,
    currentDay: 1,
    restrictionReasons: safetyRestrictionReasons(input.safety),
    safety: input.safety,
  };
}

export const STAGE_KEYS: StageKey[] = STAGE_ORDER.map((s) => s.key);
