import { useUserStore } from '../stores/userStore';
import { useSettingsStore } from '../stores/settingsStore';
import { useChallengeStore } from '../stores/challengeStore';
import { useTaskStore } from '../stores/taskStore';
import { useRecordStore } from '../stores/recordStore';
import { useRewardStore } from '../stores/rewardStore';
import { useRoomStore, sanitizeEquippedAccessory } from '../stores/roomStore';
import { useSafetyStore } from '../stores/safetyStore';
import {
  buildBackupFile, findInvalidJsonValues, mergeBackupPayload, migrateBackupFile, parseBackupFile, summarizeBackupFile,
  type BackupFile, type BackupPayload, type BackupSummary, type ImportValidationError,
} from './backupService';

/**
 * 唯一會實際碰 store 的地方。backupService.ts 本身完全不 import 任何 store,
 * 純函式(驗證/migration/合併)可以直接單元測試;這一層只負責「讀 store 現況組成 payload」
 * 與「把驗證通過的 payload 寫回 store」,並提供快照/回滾。
 */

export function collectBackupPayload(): BackupPayload {
  const user = useUserStore.getState();
  const settings = useSettingsStore.getState();
  const challenge = useChallengeStore.getState();
  const tasks = useTaskStore.getState();
  const records = useRecordStore.getState();
  const reward = useRewardStore.getState();
  const room = useRoomStore.getState();
  const safety = useSafetyStore.getState();

  return {
    user: {
      onboardingComplete: user.onboardingComplete,
      ageConfirmed18: user.ageConfirmed18,
      draft: user.draft as Record<string, unknown>,
      firstDataCreatedAt: user.firstDataCreatedAt,
      heightCm: user.heightCm,
    },
    settings: {
      language: settings.language,
      theme: settings.theme,
      unitWeight: settings.unitWeight,
      catTone: settings.catTone,
      reduceMotion: settings.reduceMotion,
      calorieMode: settings.calorieMode,
      customCalorieNote: settings.customCalorieNote,
      waterGoalMl: settings.waterGoalMl,
      trackingEnabled: settings.trackingEnabled,
      quickRecordButtons: settings.quickRecordButtons,
      notifications: settings.notifications,
    },
    challenge: {
      challenge: challenge.challenge,
      archivedChallenges: challenge.archivedChallenges,
      restCredits: challenge.restCredits,
      weeklyReviews: challenge.weeklyReviews,
      returnFlow: challenge.returnFlow,
      consecutiveUnrecorded: challenge.consecutiveUnrecorded,
    },
    tasks: {
      dailyTasks: tasks.dailyTasks,
      dayKindOverride: tasks.dayKindOverride,
      dayStatus: tasks.dayStatus,
      statusRewardGranted: tasks.statusRewardGranted,
    },
    records: {
      foodEntries: records.foodEntries,
      favoriteFoodIds: records.favoriteFoodIds,
      fullnessEntries: records.fullnessEntries,
      waterEntries: records.waterEntries,
      weightEntries: records.weightEntries,
      exerciseEntries: records.exerciseEntries,
      sleepEntries: records.sleepEntries,
      moodEntries: records.moodEntries,
      cycleEntries: records.cycleEntries,
      recoveryDayEntries: records.recoveryDayEntries,
      cravingEntries: records.cravingEntries,
      measurementEntries: records.measurementEntries,
    },
    wallet: { wallet: reward.wallet },
    room: {
      inventory: room.inventory,
      purchases: room.purchases,
      roomLayout: room.roomLayout,
      floorBackgroundId: room.floorBackgroundId,
      catAccessoryId: room.catAccessoryId,
      achievementsUnlocked: room.achievementsUnlocked,
      hasArrangedRoomOnce: room.hasArrangedRoomOnce,
    },
    safety: { underweightAcknowledgements: safety.underweightAcknowledgements },
  };
}

interface StoreSnapshot {
  user: ReturnType<typeof useUserStore.getState>;
  settings: ReturnType<typeof useSettingsStore.getState>;
  challenge: ReturnType<typeof useChallengeStore.getState>;
  tasks: ReturnType<typeof useTaskStore.getState>;
  records: ReturnType<typeof useRecordStore.getState>;
  reward: ReturnType<typeof useRewardStore.getState>;
  room: ReturnType<typeof useRoomStore.getState>;
  safety: ReturnType<typeof useSafetyStore.getState>;
}

function snapshotStores(): StoreSnapshot {
  return {
    user: useUserStore.getState(),
    settings: useSettingsStore.getState(),
    challenge: useChallengeStore.getState(),
    tasks: useTaskStore.getState(),
    records: useRecordStore.getState(),
    reward: useRewardStore.getState(),
    room: useRoomStore.getState(),
    safety: useSafetyStore.getState(),
  };
}

/** 快照本身是完整的 store 狀態(含 actions),回滾用 replace=true 整個換回去,和「合併/覆蓋匯入資料只換資料欄位」是兩回事,不能混用 */
function restoreSnapshot(snap: StoreSnapshot) {
  useUserStore.setState(snap.user, true);
  useSettingsStore.setState(snap.settings, true);
  useChallengeStore.setState(snap.challenge, true);
  useTaskStore.setState(snap.tasks, true);
  useRecordStore.setState(snap.records, true);
  useRewardStore.setState(snap.reward, true);
  useRoomStore.setState(snap.room, true);
  useSafetyStore.setState(snap.safety, true);
}

/** 把驗證通過的 payload 寫回各 store。用預設的 merge setState(不是 replace),才不會把 action 方法蓋掉 */
function applyPayloadToStores(payload: BackupPayload) {
  useUserStore.setState(payload.user);
  useSettingsStore.setState(payload.settings);
  useChallengeStore.setState(payload.challenge);
  useTaskStore.setState(payload.tasks);
  useRecordStore.setState(payload.records);
  useRewardStore.setState(payload.wallet);
  useRoomStore.setState(payload.room);
  useSafetyStore.setState(payload.safety);
  // 匯入的備份可能來自不同時間點/裝置,catAccessoryId 與合併後的 inventory 未必還對得上,
  // 匯入完成後立刻校正一次,不合法就安全回退為 null(不崩潰、不顯示破圖)
  const room = useRoomStore.getState();
  const safeAccessory = sanitizeEquippedAccessory(room.catAccessoryId, room.inventory);
  if (safeAccessory !== room.catAccessoryId) useRoomStore.setState({ catAccessoryId: safeAccessory });
}

export function exportBackupNow(locale: string): { ok: true; file: BackupFile } | { ok: false; error: string } {
  try {
    const payload = collectBackupPayload();
    const invalidPaths = findInvalidJsonValues(payload);
    if (invalidPaths.length > 0) {
      return { ok: false, error: 'invalidData' };
    }
    const file = buildBackupFile(payload, locale, new Date().toISOString());
    return { ok: true, file };
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : 'unknown' };
  }
}

export type ImportMode = 'overwrite' | 'merge';
export type ImportOutcome =
  | { ok: true; summary: BackupSummary }
  | { ok: false; error: ImportValidationError | 'futureVersion' | 'unsupportedVersion' | 'applyFailed' };

/** 只驗證＋回摘要,不寫入任何 store,給匯入前的二次確認畫面用 */
export function previewBackupFile(raw: string): { ok: true; file: BackupFile; summary: BackupSummary } | { ok: false; error: ImportValidationError | 'futureVersion' | 'unsupportedVersion' } {
  const parsed = parseBackupFile(raw);
  if (!parsed.ok) return parsed;
  const migrated = migrateBackupFile(parsed.file);
  if (!migrated.ok) return migrated;
  return { ok: true, file: migrated.file, summary: summarizeBackupFile(migrated.file) };
}

/** 已經驗證＋使用者二次確認過的 BackupFile,依模式寫入 store;失敗一律回滾,不留下半套資料 */
export function applyImport(file: BackupFile, mode: ImportMode): ImportOutcome {
  const snapshot = snapshotStores();
  try {
    const payloadToApply = mode === 'overwrite' ? file.payload : mergeBackupPayload(collectBackupPayload(), file.payload);
    applyPayloadToStores(payloadToApply);
    // 匯入的挑戰資料可能是很久以前的匯出(舊 currentDay),寫入後立刻依真實日期重新同步一次,不留下過期的 Day
    useChallengeStore.getState().syncChallengeDayWithToday();
    return { ok: true, summary: summarizeBackupFile(file) };
  } catch {
    restoreSnapshot(snapshot);
    return { ok: false, error: 'applyFailed' };
  }
}
