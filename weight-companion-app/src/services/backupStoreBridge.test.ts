import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { applyImport, collectBackupPayload, exportBackupNow, previewBackupFile } from './backupStoreBridge';
import { findInvalidJsonValues } from './backupService';
import { createChallenge } from './challengeService';
import { useUserStore } from '../stores/userStore';
import { useSettingsStore } from '../stores/settingsStore';
import { useChallengeStore } from '../stores/challengeStore';
import { useTaskStore } from '../stores/taskStore';
import { useRecordStore } from '../stores/recordStore';
import { useRewardStore } from '../stores/rewardStore';
import { useRoomStore } from '../stores/roomStore';
import { useSafetyStore } from '../stores/safetyStore';
import type { SafetyScreening } from '../types';

const noSafety: SafetyScreening = {
  exerciseLimit: false, fluidLimit: false, eatingConcern: false, pregnancyOrNursing: false,
  professionalGuidance: false, unsure: false, preferNotToSay: false,
};

function resetAllStores() {
  useUserStore.getState().resetAll();
  useSettingsStore.getState().resetAll();
  useChallengeStore.getState().resetAll();
  useTaskStore.getState().resetAll();
  useRecordStore.getState().resetAll();
  useRewardStore.getState().resetAll();
  useRoomStore.getState().resetAll();
  useSafetyStore.getState().resetAll();
}

beforeEach(() => {
  resetAllStores();
});

afterEach(() => {
  vi.useRealTimers();
});

describe('exportBackupNow', () => {
  it('1／2. 依真實 store 現況匯出,包含 schemaVersion,且不含 undefined/NaN/Infinity', () => {
    useUserStore.getState().setHeightCm(160);
    useRecordStore.getState().addWater('2026-08-01', 500);
    const result = exportBackupNow('zh-TW');
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.file.schemaVersion).toBeGreaterThan(0);
    expect(findInvalidJsonValues(result.file)).toEqual([]);
    expect(result.file.payload.records.waterEntries).toHaveLength(1);
    expect(result.file.payload.user.heightCm).toBe(160);
  });
});

describe('3／7. applyImport(完整覆蓋模式)', () => {
  it('匯入成功後,目前資料被備份內容取代', () => {
    useRecordStore.getState().addWater('2026-08-01', 250);
    const exported = exportBackupNow('zh-TW');
    expect(exported.ok).toBe(true);
    if (!exported.ok) return;

    // 模擬「匯入前又新增了一筆不在備份裡的資料」,完整覆蓋後這筆不應該存在
    useRecordStore.getState().addWater('2026-08-02', 9999);
    expect(useRecordStore.getState().waterEntries).toHaveLength(2);

    const outcome = applyImport(exported.file, 'overwrite');
    expect(outcome.ok).toBe(true);
    expect(useRecordStore.getState().waterEntries).toHaveLength(1);
    expect(useRecordStore.getState().waterEntries[0].amountMl).toBe(250);
  });
});

describe('合併模式(整合測試)', () => {
  it('保留既有資料,新增備份裡沒有的紀錄,同 id 不重複', () => {
    useRecordStore.getState().addWater('2026-08-01', 250);
    const exported = exportBackupNow('zh-TW');
    expect(exported.ok).toBe(true);
    if (!exported.ok) return;

    useRecordStore.getState().addWater('2026-08-02', 500); // 匯入前才新增,備份裡沒有
    const outcome = applyImport(exported.file, 'merge');
    expect(outcome.ok).toBe(true);
    // 合併後兩筆都在(備份裡的 250 + 匯入前新增的 500),不會遺失,也不會重複
    expect(useRecordStore.getState().waterEntries).toHaveLength(2);
  });
});

describe('11. 匯入失敗時 rollback,不破壞現有資料', () => {
  it('合併計算過程丟例外時(例如備份檔案的紀錄陣列損壞成 null),整個匯入失敗且不動任何 store', () => {
    useRecordStore.getState().addWater('2026-08-01', 250);
    const before = useRecordStore.getState().waterEntries;

    const exported = exportBackupNow('zh-TW');
    expect(exported.ok).toBe(true);
    if (!exported.ok) return;

    // 模擬「驗證後才發現內容其實壞掉」的邊界情況:foodEntries 損壞成 null,
    // 在合併模式下 mergeRecordsPayload 對它呼叫 forEach 會直接丟例外
    const brokenFile = {
      ...exported.file,
      payload: {
        ...exported.file.payload,
        records: { ...exported.file.payload.records, foodEntries: null as never },
      },
    };

    const outcome = applyImport(brokenFile, 'merge');
    expect(outcome.ok).toBe(false);
    if (!outcome.ok) expect(outcome.error).toBe('applyFailed');
    // 沒有任何 store 被動過,原本的水紀錄還在
    expect(useRecordStore.getState().waterEntries).toEqual(before);
  });
});

describe('previewBackupFile', () => {
  it('5. 未知的未來版本被拒絕,不會進一步預覽', () => {
    const exported = exportBackupNow('zh-TW');
    expect(exported.ok).toBe(true);
    if (!exported.ok) return;
    const future = { ...exported.file, schemaVersion: exported.file.schemaVersion + 999 };
    const preview = previewBackupFile(JSON.stringify(future));
    expect(preview.ok).toBe(false);
  });

  it('4. 格式錯誤的檔案不會修改任何現有資料(因為根本不會走到 apply)', () => {
    useRecordStore.getState().addWater('2026-08-01', 250);
    const before = useRecordStore.getState().waterEntries;
    const preview = previewBackupFile('{ this is not valid json');
    expect(preview.ok).toBe(false);
    expect(useRecordStore.getState().waterEntries).toEqual(before);
  });
});

describe('15. 清除全部資料後,舊 Records／BMI 來源／房間資料都不存在', () => {
  it('呼叫各 store 既有的 resetAll() 後,不殘留任何舊資料', () => {
    useUserStore.getState().setHeightCm(170);
    useRecordStore.getState().addWater('2026-08-01', 500);
    useRecordStore.getState().addWeight({ date: '2026-08-01', time: '08:00', weightKg: 60, context: 'morning' });
    useRoomStore.getState().addPurchasedOnly('plant_small', 90);

    resetAllStores();

    expect(useUserStore.getState().heightCm).toBeUndefined();
    expect(useRecordStore.getState().waterEntries).toEqual([]);
    expect(useRecordStore.getState().weightEntries).toEqual([]);
    expect(useRoomStore.getState().inventory).not.toContain('plant_small');
    expect(useUserStore.getState().onboardingComplete).toBe(false);
  });

  it('清除全部資料後,黑貓配件穿戴狀態也一併回到未穿戴(null)', () => {
    useRoomStore.getState().addPurchasedOnly('cat_scarf', 160);
    useRoomStore.getState().equipCatAccessory('cat_scarf');
    expect(useRoomStore.getState().catAccessoryId).toBe('cat_scarf');

    resetAllStores();

    expect(useRoomStore.getState().catAccessoryId).toBeNull();
  });
});

describe('黑貓配件穿戴狀態(catAccessoryId)的備份匯出／匯入(整合測試)', () => {
  it('6. 匯出備份時包含目前穿戴中的配件', () => {
    useRoomStore.getState().addPurchasedOnly('cat_scarf', 160);
    useRoomStore.getState().equipCatAccessory('cat_scarf');
    const exported = exportBackupNow('zh-TW');
    expect(exported.ok).toBe(true);
    if (!exported.ok) return;
    expect(exported.file.payload.room.catAccessoryId).toBe('cat_scarf');
  });

  it('7. 匯入備份後正確還原穿戴狀態(不是沿用匯入當下的本機狀態)', () => {
    useRoomStore.getState().addPurchasedOnly('cat_scarf', 160);
    useRoomStore.getState().equipCatAccessory('cat_scarf');
    const exported = exportBackupNow('zh-TW');
    expect(exported.ok).toBe(true);
    if (!exported.ok) return;

    useRoomStore.getState().unequipCatAccessory(); // 模擬匯入前本機狀態已經不同(例如換裝置)
    const outcome = applyImport(exported.file, 'overwrite');
    expect(outcome.ok).toBe(true);
    expect(useRoomStore.getState().catAccessoryId).toBe('cat_scarf');
  });

  it('9. 匯入後 catAccessoryId 與 inventory 對不上時(例如備份檔損壞/被手動改過),自動回退為 null,不崩潰', () => {
    useRoomStore.getState().addPurchasedOnly('cat_scarf', 160);
    useRoomStore.getState().equipCatAccessory('cat_scarf');
    const exported = exportBackupNow('zh-TW');
    expect(exported.ok).toBe(true);
    if (!exported.ok) return;

    // 模擬損壞的備份檔:inventory 被改成不含 cat_scarf,但 catAccessoryId 仍指向它
    const broken = {
      ...exported.file,
      payload: {
        ...exported.file.payload,
        room: {
          ...exported.file.payload.room,
          inventory: exported.file.payload.room.inventory.filter((id) => id !== 'cat_scarf'),
        },
      },
    };
    const outcome = applyImport(broken, 'overwrite');
    expect(outcome.ok).toBe(true);
    expect(useRoomStore.getState().catAccessoryId).toBeNull();
    expect(useRoomStore.getState().inventory).not.toContain('cat_scarf');
  });
});

describe('19. 匯入備份後重新同步 Day', () => {
  it('匯入很久以前匯出的備份後,currentDay 立刻依「今天」重新同步,不是沿用備份裡的舊值', () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-08-01T09:00:00'));
    useChallengeStore.getState().setChallenge(createChallenge({
      durationDays: 180, goalType: 'both', setupMode: 'quick', difficulty: 'normal', catTone: 'gentle', safety: noSafety,
    }));

    const exported = exportBackupNow('zh-TW');
    expect(exported.ok).toBe(true);
    if (!exported.ok) return;
    expect(exported.file.payload.challenge.challenge?.currentDay).toBe(1);

    // 模擬「10 天後才把這份舊備份匯入」
    vi.setSystemTime(new Date('2026-08-11T09:00:00'));
    const outcome = applyImport(exported.file, 'overwrite');
    expect(outcome.ok).toBe(true);

    expect(useChallengeStore.getState().challenge?.currentDay).toBe(11);
  });
});

describe('11. 匯入備份後同步不會重複解鎖階段成就', () => {
  it('備份匯出時已經解鎖 launch_stage_complete,匯入同一份備份後不會產生新的解鎖時間戳', () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-08-01T09:00:00'));
    useChallengeStore.getState().setChallenge(createChallenge({
      durationDays: 180, goalType: 'both', setupMode: 'quick', difficulty: 'normal', catTone: 'gentle', safety: noSafety,
    }));
    // 追到 Day28,跨出啟動期(Day1~27),觸發一次正式解鎖
    vi.setSystemTime(new Date('2026-08-28T09:00:00'));
    useChallengeStore.getState().syncChallengeDayWithToday();
    const unlockedAt = useRoomStore.getState().achievementsUnlocked.launch_stage_complete;
    expect(unlockedAt).toBeTruthy();

    const exported = exportBackupNow('zh-TW');
    expect(exported.ok).toBe(true);
    if (!exported.ok) return;
    expect(exported.file.payload.room.achievementsUnlocked.launch_stage_complete).toBe(unlockedAt);

    // 同一天把這份備份重新匯入一次(例如換裝置還原、或誤重複匯入)
    const outcome = applyImport(exported.file, 'overwrite');
    expect(outcome.ok).toBe(true);

    expect(useRoomStore.getState().achievementsUnlocked.launch_stage_complete).toBe(unlockedAt);
  });
});

describe('collectBackupPayload 只包含正式資料 store,payload 結構穩定', () => {
  it('回傳的 payload 涵蓋 user/settings/challenge/tasks/records/wallet/room/safety 八個區塊', () => {
    const payload = collectBackupPayload();
    expect(Object.keys(payload).sort()).toEqual(
      ['challenge', 'records', 'room', 'safety', 'settings', 'tasks', 'user', 'wallet'].sort()
    );
  });
});
