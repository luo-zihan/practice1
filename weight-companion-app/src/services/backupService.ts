import type {
  CatTone, Challenge, CravingEntry, CycleEntry, DailyStatus, DailyTaskInstance, ExerciseEntry, FoodEntry, Language, MeasurementEntry, MoodEntry,
  Purchase, RecoveryDayEntry, RestCreditState, ReturnFlowState, RoomAssetInstance, SleepEntry, ThemeMode, UnitWeight, WaterEntry, Wallet,
  WeeklyReviewRecord, WeightEntry,
} from '../types';
import type { OnboardingDraft } from '../stores/userStore';
import type { CalorieMode, NotificationSettings, QuickRecordKey } from '../stores/settingsStore';
import type { UnderweightGoalAcknowledgement } from '../utils/underweightAcknowledgement';
import { CURRENT_BACKUP_SCHEMA_VERSION, APP_VERSION } from '../constants/version';

/**
 * 正式備份服務:匯出/驗證/migration/合併全部是純函式(除了 collectBackupPayload 讀 store 現況),
 * 方便測試,也方便匯入頁在「先驗證、通過才寫入 store」的流程裡重複使用。
 * 只涵蓋使用者的正式資料這 8 個 store,刻意不包含 wca:v1:ui(暫存 UI 狀態)與
 * wca:v1:prototype(開發測試工具狀態),符合「不匯出暫存 UI 狀態／開發工具狀態」的規則。
 */

export const BACKUP_STORE_KEYS = ['user', 'settings', 'challenge', 'tasks', 'records', 'wallet', 'room', 'safety'] as const;
export type BackupStoreKey = typeof BACKUP_STORE_KEYS[number];

export interface FullnessEntryBackup { id: string; date: string; createdAt: string }

export interface BackupSettingsPayload {
  language: Language;
  theme: ThemeMode;
  unitWeight: UnitWeight;
  catTone: CatTone;
  reduceMotion: boolean;
  calorieMode: CalorieMode;
  customCalorieNote: string;
  waterGoalMl: number;
  trackingEnabled: { food: boolean; water: boolean; weight: boolean; exercise: boolean; sleep: boolean; mood: boolean; cycle: boolean };
  quickRecordButtons: QuickRecordKey[];
  notifications: NotificationSettings;
}

export interface BackupPayload {
  user: {
    onboardingComplete: boolean;
    ageConfirmed18: boolean;
    draft: OnboardingDraft;
    firstDataCreatedAt?: string;
    heightCm?: number;
  };
  settings: BackupSettingsPayload;
  challenge: {
    challenge: Challenge | null;
    archivedChallenges: Challenge[];
    restCredits: RestCreditState & { formalDayCounter: number };
    weeklyReviews: WeeklyReviewRecord[];
    returnFlow: ReturnFlowState;
    consecutiveUnrecorded: number;
  };
  tasks: {
    dailyTasks: Record<string, DailyTaskInstance[]>;
    dayKindOverride: Record<string, 'rest' | 'recovery'>;
    dayStatus: Record<string, DailyStatus>;
    statusRewardGranted: Record<string, number>;
  };
  records: {
    foodEntries: FoodEntry[];
    favoriteFoodIds: string[];
    fullnessEntries: FullnessEntryBackup[];
    waterEntries: WaterEntry[];
    weightEntries: WeightEntry[];
    exerciseEntries: ExerciseEntry[];
    sleepEntries: SleepEntry[];
    moodEntries: MoodEntry[];
    cycleEntries: CycleEntry[];
    recoveryDayEntries: RecoveryDayEntry[];
    cravingEntries: CravingEntry[];
    measurementEntries: MeasurementEntry[];
  };
  wallet: { wallet: Wallet };
  room: {
    inventory: string[];
    purchases: Purchase[];
    roomLayout: RoomAssetInstance[];
    floorBackgroundId: string;
    catAccessoryId: string | null;
    achievementsUnlocked: Record<string, string>;
    hasArrangedRoomOnce: boolean;
  };
  safety: { underweightAcknowledgements: UnderweightGoalAcknowledgement[] };
}

export interface BackupFile {
  schemaVersion: number;
  exportedAt: string;
  appVersion: string;
  locale: string;
  payload: BackupPayload;
}

export function buildBackupFilename(dateStr: string): string {
  return `180-day-companion-backup-${dateStr}.json`;
}

/**
 * 遞迴檢查是否有 NaN / Infinity,以及「陣列裡的 undefined」,回傳所有命中的路徑;空陣列代表乾淨可以匯出。
 * 物件的選填欄位本來就可以是 undefined(例如還沒設定身高),JSON.stringify 會自然省略該欄位,
 * 這是正常情況,不算異常;但陣列裡的 undefined 會被 JSON.stringify 靜默轉成 null,可能悄悄
 * 損壞資料(例如清單裡少一筆卻看不出來),所以只有這種情況才需要攔下來。
 */
export function findInvalidJsonValues(value: unknown, path = '$'): string[] {
  if (typeof value === 'number' && !Number.isFinite(value)) return [path];
  if (Array.isArray(value)) {
    return value.flatMap((v, i) => {
      if (v === undefined) return [`${path}[${i}]`];
      return findInvalidJsonValues(v, `${path}[${i}]`);
    });
  }
  if (value !== null && typeof value === 'object') {
    return Object.entries(value).flatMap(([k, v]) => {
      if (v === undefined) return [];
      return findInvalidJsonValues(v, `${path}.${k}`);
    });
  }
  return [];
}

export function buildBackupFile(payload: BackupPayload, locale: string, exportedAt: string): BackupFile {
  return {
    schemaVersion: CURRENT_BACKUP_SCHEMA_VERSION,
    exportedAt,
    appVersion: APP_VERSION,
    locale,
    payload,
  };
}

// ---------------------------------------------------------------------------
// 匯入驗證:不可直接信任外部 JSON,逐層檢查結構與型別後才回傳可用的 BackupFile
// ---------------------------------------------------------------------------

function isPlainObject(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null && !Array.isArray(v);
}

function isIsoDateString(v: unknown): v is string {
  return typeof v === 'string' && v.length > 0 && !Number.isNaN(new Date(v).getTime());
}

export type ImportValidationError =
  | 'invalidJson' | 'invalidStructure' | 'invalidSchemaVersion' | 'invalidDate' | 'missingField' | 'invalidRecordsPayload';

const RECORD_ARRAY_FIELDS: (keyof BackupPayload['records'])[] = [
  'foodEntries', 'favoriteFoodIds', 'fullnessEntries', 'waterEntries', 'weightEntries', 'exerciseEntries',
  'sleepEntries', 'moodEntries', 'cycleEntries', 'recoveryDayEntries', 'cravingEntries', 'measurementEntries',
];

/** 只做「結構與型別」驗證,不管內容是否合理(例如體重是否在常見範圍),那是各紀錄自己的既有規則 */
export function parseBackupFile(raw: string): { ok: true; file: BackupFile } | { ok: false; error: ImportValidationError } {
  let json: unknown;
  try {
    json = JSON.parse(raw);
  } catch {
    return { ok: false, error: 'invalidJson' };
  }
  if (!isPlainObject(json)) return { ok: false, error: 'invalidStructure' };

  const { schemaVersion, exportedAt, appVersion, locale, payload } = json;
  if (typeof schemaVersion !== 'number' || !Number.isFinite(schemaVersion) || schemaVersion < 1) {
    return { ok: false, error: 'invalidSchemaVersion' };
  }
  if (!isIsoDateString(exportedAt)) return { ok: false, error: 'invalidDate' };
  if (typeof appVersion !== 'string' || typeof locale !== 'string') return { ok: false, error: 'invalidStructure' };
  if (!isPlainObject(payload)) return { ok: false, error: 'invalidStructure' };

  for (const key of BACKUP_STORE_KEYS) {
    if (!isPlainObject(payload[key])) return { ok: false, error: 'missingField' };
  }

  const records = payload.records as Record<string, unknown>;
  for (const field of RECORD_ARRAY_FIELDS) {
    if (!Array.isArray(records[field])) return { ok: false, error: 'invalidRecordsPayload' };
  }

  return { ok: true, file: json as unknown as BackupFile };
}

// ---------------------------------------------------------------------------
// migration:未知的未來版本一律拒絕;舊版本要先轉換成目前版本才能繼續驗證/匯入
// ---------------------------------------------------------------------------

export type BackupMigrator = (file: BackupFile) => BackupFile;

/**
 * 版本→「把這個版本轉成下一版」的純函式表。目前只有 v1(=CURRENT_BACKUP_SCHEMA_VERSION),
 * 還沒有需要轉換的舊版本,先留空表。未來備份格式改版時,在這裡新增
 * `1: (file) => ({ ...file, schemaVersion: 2, payload: 轉換後的新結構 })`,
 * migrateBackupFile 會逐版套用,不會跳過任何一版,也不會默默丟資料。
 */
export const BACKUP_MIGRATIONS: Record<number, BackupMigrator> = {};

/** migrations 參數預設用正式表,測試時可以傳入假的轉換表驗證「逐版套用」的邏輯本身,不需要真的有舊版本存在 */
export function migrateBackupFile(
  file: BackupFile,
  migrations: Record<number, BackupMigrator> = BACKUP_MIGRATIONS
): { ok: true; file: BackupFile } | { ok: false; error: 'futureVersion' | 'unsupportedVersion' } {
  if (file.schemaVersion > CURRENT_BACKUP_SCHEMA_VERSION) {
    return { ok: false, error: 'futureVersion' };
  }
  let current = file;
  let guard = 0;
  while (current.schemaVersion < CURRENT_BACKUP_SCHEMA_VERSION) {
    const migrate = migrations[current.schemaVersion];
    if (!migrate) return { ok: false, error: 'unsupportedVersion' };
    current = migrate(current);
    guard += 1;
    if (guard > 50) return { ok: false, error: 'unsupportedVersion' }; // 防呆,不應該發生
  }
  return { ok: true, file: current };
}

export interface BackupSummary {
  exportedAt: string;
  appVersion: string;
  recordCount: number;
  roomAssetCount: number;
}

export function summarizeBackupFile(file: BackupFile): BackupSummary {
  const records = file.payload.records;
  const recordCount = RECORD_ARRAY_FIELDS.reduce((sum, field) => sum + (records[field]?.length ?? 0), 0);
  return {
    exportedAt: file.exportedAt,
    appVersion: file.appVersion,
    recordCount,
    roomAssetCount: file.payload.room.inventory.length,
  };
}

// ---------------------------------------------------------------------------
// 合併模式:依 id/日期/組合鍵去重,星願幣與購買紀錄不重複累加,詳見各欄位規則註解
// ---------------------------------------------------------------------------

function dedupeBy<T>(existing: T[], imported: T[], keyOf: (item: T) => string): T[] {
  const map = new Map<string, T>();
  existing.forEach((item) => map.set(keyOf(item), item));
  imported.forEach((item) => map.set(keyOf(item), item)); // 同 key 以匯入資料為準
  return [...map.values()];
}

function unionStrings(existing: string[], imported: string[]): string[] {
  return [...new Set([...existing, ...imported])];
}

export function mergeRecordsPayload(existing: BackupPayload['records'], imported: BackupPayload['records']): BackupPayload['records'] {
  return {
    foodEntries: dedupeBy(existing.foodEntries, imported.foodEntries, (e) => e.id),
    favoriteFoodIds: unionStrings(existing.favoriteFoodIds, imported.favoriteFoodIds),
    fullnessEntries: dedupeBy(existing.fullnessEntries, imported.fullnessEntries, (e) => e.id),
    waterEntries: dedupeBy(existing.waterEntries, imported.waterEntries, (e) => e.id),
    weightEntries: dedupeBy(existing.weightEntries, imported.weightEntries, (e) => e.id),
    exerciseEntries: dedupeBy(existing.exerciseEntries, imported.exerciseEntries, (e) => e.id),
    sleepEntries: dedupeBy(existing.sleepEntries, imported.sleepEntries, (e) => e.id),
    moodEntries: dedupeBy(existing.moodEntries, imported.moodEntries, (e) => e.id),
    cycleEntries: dedupeBy(existing.cycleEntries, imported.cycleEntries, (e) => e.id),
    // RecoveryDayEntry 沒有 id 欄位,一天只會有一筆,依 date 去重
    recoveryDayEntries: dedupeBy(existing.recoveryDayEntries, imported.recoveryDayEntries, (e) => e.date),
    cravingEntries: dedupeBy(existing.cravingEntries, imported.cravingEntries, (e) => e.id),
    measurementEntries: dedupeBy(existing.measurementEntries, imported.measurementEntries, (e) => e.id),
  };
}

export function mergeTasksPayload(existing: BackupPayload['tasks'], imported: BackupPayload['tasks']): BackupPayload['tasks'] {
  // 全部是「日期 -> 當天資料」的物件,依日期 key 合併,同一天以匯入資料為準,
  // 不是陣列疊加,不會造成重複計算
  return {
    dailyTasks: { ...existing.dailyTasks, ...imported.dailyTasks },
    dayKindOverride: { ...existing.dayKindOverride, ...imported.dayKindOverride },
    dayStatus: { ...existing.dayStatus, ...imported.dayStatus },
    statusRewardGranted: { ...existing.statusRewardGranted, ...imported.statusRewardGranted },
  };
}

/**
 * 星願幣是「單一數值」,不是清單,合併時不能兩邊相加(否則同一筆錢會被算兩次)。
 * 採用「匯入資料的錢包整包覆蓋」,但已領取記錄(claimedTaskIds/claimedEventKeys,防重複發獎用)
 * 用聯集合併,確保之後 recalc 不會因為合併漏掉「已經領過」的標記而重複發獎。
 */
export function mergeWalletPayload(existing: BackupPayload['wallet'], imported: BackupPayload['wallet']): BackupPayload['wallet'] {
  return {
    wallet: {
      ...imported.wallet,
      claimedTaskIds: unionStrings(existing.wallet.claimedTaskIds, imported.wallet.claimedTaskIds),
      claimedEventKeys: unionStrings(existing.wallet.claimedEventKeys, imported.wallet.claimedEventKeys),
    },
  };
}

/** 購買紀錄沒有唯一 id,用「品項+購買時間」當組合鍵去重,避免同一筆購買被合併成兩筆(重複扣款的痕跡) */
export function mergeRoomPayload(existing: BackupPayload['room'], imported: BackupPayload['room']): BackupPayload['room'] {
  return {
    inventory: unionStrings(existing.inventory, imported.inventory),
    purchases: dedupeBy(existing.purchases, imported.purchases, (p) => `${p.itemId}__${p.purchasedAt}`),
    roomLayout: dedupeBy(existing.roomLayout, imported.roomLayout, (r) => r.instanceId),
    floorBackgroundId: imported.floorBackgroundId ?? existing.floorBackgroundId,
    catAccessoryId: imported.catAccessoryId ?? existing.catAccessoryId,
    achievementsUnlocked: { ...existing.achievementsUnlocked, ...imported.achievementsUnlocked },
    hasArrangedRoomOnce: existing.hasArrangedRoomOnce || imported.hasArrangedRoomOnce,
  };
}

export function mergeSafetyPayload(existing: BackupPayload['safety'], imported: BackupPayload['safety']): BackupPayload['safety'] {
  return { underweightAcknowledgements: dedupeBy(existing.underweightAcknowledgements, imported.underweightAcknowledgements, (a) => a.id) };
}

export function mergeChallengePayload(existing: BackupPayload['challenge'], imported: BackupPayload['challenge']): BackupPayload['challenge'] {
  return {
    challenge: imported.challenge ?? existing.challenge,
    archivedChallenges: dedupeBy(existing.archivedChallenges, imported.archivedChallenges, (c) => c.id),
    restCredits: imported.restCredits ?? existing.restCredits,
    weeklyReviews: dedupeBy(existing.weeklyReviews, imported.weeklyReviews, (w) => w.weekKey),
    returnFlow: imported.returnFlow ?? existing.returnFlow,
    consecutiveUnrecorded: imported.consecutiveUnrecorded ?? existing.consecutiveUnrecorded,
  };
}

/**
 * 合併模式下,完整的合併結果。使用者偏好(settings)與個人檔案(user)以「匯入資料整包覆蓋」為準——
 * 這兩類本質上是「當下設定值」而非可疊加的清單,逐欄位合併新舊反而容易產生不一致的組合
 * (例如語言設一半、身高設一半),所以採用單一明確規則:以匯入資料為準,不做逐欄位合併。
 */
export function mergeBackupPayload(existing: BackupPayload, imported: BackupPayload): BackupPayload {
  return {
    user: { ...imported.user },
    settings: { ...imported.settings },
    challenge: mergeChallengePayload(existing.challenge, imported.challenge),
    tasks: mergeTasksPayload(existing.tasks, imported.tasks),
    records: mergeRecordsPayload(existing.records, imported.records),
    wallet: mergeWalletPayload(existing.wallet, imported.wallet),
    room: mergeRoomPayload(existing.room, imported.room),
    safety: mergeSafetyPayload(existing.safety, imported.safety),
  };
}
