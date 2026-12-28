import { describe, expect, it } from 'vitest';
import {
  BACKUP_STORE_KEYS, buildBackupFile, buildBackupFilename, findInvalidJsonValues, mergeRecordsPayload, mergeRoomPayload, mergeWalletPayload,
  migrateBackupFile, parseBackupFile, summarizeBackupFile, type BackupMigrator, type BackupPayload,
} from './backupService';
import { CURRENT_BACKUP_SCHEMA_VERSION } from '../constants/version';

function emptyPayload(): BackupPayload {
  return {
    user: { onboardingComplete: true, ageConfirmed18: true, draft: {}, heightCm: 160 },
    settings: {
      language: 'zh-TW', theme: 'system', unitWeight: 'kg', catTone: 'gentle', reduceMotion: false, calorieMode: 'range',
      customCalorieNote: '', waterGoalMl: 2000,
      trackingEnabled: { food: true, water: true, weight: true, exercise: true, sleep: true, mood: true, cycle: true },
      quickRecordButtons: ['food', 'water', 'weight', 'exercise', 'more'],
      notifications: {
        generalEnabled: true, waterEnabled: true, dndEnabled: true, dndStart: '23:00', dndEnd: '08:00', mergeNotifications: true, sensitivePreview: false,
      },
    },
    challenge: {
      challenge: null, archivedChallenges: [], restCredits: { available: 0, totalEarned: 0, lastAwardedAtDay: 0, usedDates: [], formalDayCounter: 0 },
      weeklyReviews: [], returnFlow: {}, consecutiveUnrecorded: 0,
    },
    tasks: { dailyTasks: {}, dayKindOverride: {}, dayStatus: {}, statusRewardGranted: {} },
    records: {
      foodEntries: [], favoriteFoodIds: [], fullnessEntries: [], waterEntries: [], weightEntries: [], exerciseEntries: [],
      sleepEntries: [], moodEntries: [], cycleEntries: [], recoveryDayEntries: [], cravingEntries: [], measurementEntries: [],
    },
    wallet: { wallet: { balance: 100, dailyEarnedDate: '', dailyEarnedAmount: 0, claimedTaskIds: [], claimedEventKeys: [] } },
    room: {
      inventory: [], purchases: [], roomLayout: [], floorBackgroundId: 'base_floor', catAccessoryId: null, achievementsUnlocked: {}, hasArrangedRoomOnce: false,
    },
    safety: { underweightAcknowledgements: [] },
  };
}

describe('buildBackupFile／buildBackupFilename', () => {
  it('1. 匯出的檔案物件包含 schemaVersion', () => {
    const file = buildBackupFile(emptyPayload(), 'zh-TW', '2026-08-01T00:00:00.000Z');
    expect(file.schemaVersion).toBe(CURRENT_BACKUP_SCHEMA_VERSION);
    expect(file.exportedAt).toBe('2026-08-01T00:00:00.000Z');
    expect(file.locale).toBe('zh-TW');
  });

  it('檔名符合建議格式', () => {
    expect(buildBackupFilename('2026-08-01')).toBe('180-day-companion-backup-2026-08-01.json');
  });

  it('正式備份不包含 prototype(開發測試工具狀態不進入使用者備份)', () => {
    expect(BACKUP_STORE_KEYS).not.toContain('prototype');
    expect(Object.keys(emptyPayload())).not.toContain('prototype');
  });
});

describe('2. findInvalidJsonValues(匯出前檢查 undefined／NaN／Infinity)', () => {
  it('乾淨的資料回傳空陣列', () => {
    expect(findInvalidJsonValues(emptyPayload())).toEqual([]);
  });

  it('抓出巢狀物件裡的 NaN', () => {
    const dirty = { a: { b: [1, 2, Number.NaN] } };
    expect(findInvalidJsonValues(dirty)).toEqual(['$.a.b[2]']);
  });

  it('抓出 Infinity,以及陣列裡的 undefined(會被 JSON.stringify 靜默轉成 null,視為異常)', () => {
    const dirty = { x: Number.POSITIVE_INFINITY, list: [1, undefined, 3] };
    const paths = findInvalidJsonValues(dirty);
    expect(paths).toContain('$.x');
    expect(paths).toContain('$.list[1]');
  });

  it('物件裡的選填欄位是 undefined 屬於正常情況(例如尚未設定身高),不算異常', () => {
    expect(findInvalidJsonValues({ heightCm: undefined, weightKg: 60 })).toEqual([]);
  });
});

describe('parseBackupFile(不可直接信任外部 JSON)', () => {
  it('3. 有效備份可以成功解析', () => {
    const file = buildBackupFile(emptyPayload(), 'zh-TW', '2026-08-01T00:00:00.000Z');
    const result = parseBackupFile(JSON.stringify(file));
    expect(result.ok).toBe(true);
  });

  it('4. 不是 JSON 的內容會被拒絕', () => {
    const result = parseBackupFile('not json {{{');
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error).toBe('invalidJson');
  });

  it('缺少必要欄位(payload 少一個 store)會被拒絕', () => {
    const file = buildBackupFile(emptyPayload(), 'zh-TW', '2026-08-01T00:00:00.000Z');
    const broken = { ...file, payload: { ...file.payload } } as unknown as Record<string, unknown>;
    delete (broken.payload as Record<string, unknown>).safety;
    const result = parseBackupFile(JSON.stringify(broken));
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error).toBe('missingField');
  });

  it('records 欄位型別錯誤(不是陣列)會被拒絕', () => {
    const file = buildBackupFile(emptyPayload(), 'zh-TW', '2026-08-01T00:00:00.000Z');
    const broken = JSON.parse(JSON.stringify(file));
    broken.payload.records.foodEntries = 'not-an-array';
    const result = parseBackupFile(JSON.stringify(broken));
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error).toBe('invalidRecordsPayload');
  });

  it('日期格式不正確會被拒絕', () => {
    const file = buildBackupFile(emptyPayload(), 'zh-TW', 'not-a-date');
    const result = parseBackupFile(JSON.stringify(file));
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error).toBe('invalidDate');
  });
});

describe('migrateBackupFile', () => {
  it('5. 未知的未來版本一律拒絕', () => {
    const file = buildBackupFile(emptyPayload(), 'zh-TW', '2026-08-01T00:00:00.000Z');
    const future = { ...file, schemaVersion: CURRENT_BACKUP_SCHEMA_VERSION + 999 };
    const result = migrateBackupFile(future);
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error).toBe('futureVersion');
  });

  it('目前版本不需要轉換,直接通過', () => {
    const file = buildBackupFile(emptyPayload(), 'zh-TW', '2026-08-01T00:00:00.000Z');
    const result = migrateBackupFile(file);
    expect(result.ok).toBe(true);
  });

  it('6. 舊版本可以依 migrations 表逐版轉換成目前版本(純函式,注入假的轉換表驗證機制本身)', () => {
    const oldFile = buildBackupFile(emptyPayload(), 'zh-TW', '2026-08-01T00:00:00.000Z');
    oldFile.schemaVersion = CURRENT_BACKUP_SCHEMA_VERSION - 1;
    const fakeMigrations: Record<number, BackupMigrator> = {
      [CURRENT_BACKUP_SCHEMA_VERSION - 1]: (f) => ({ ...f, schemaVersion: CURRENT_BACKUP_SCHEMA_VERSION }),
    };
    const result = migrateBackupFile(oldFile, fakeMigrations);
    expect(result.ok).toBe(true);
    if (result.ok) expect(result.file.schemaVersion).toBe(CURRENT_BACKUP_SCHEMA_VERSION);
  });

  it('舊版本但沒有對應的轉換函式時回傳 unsupportedVersion,不會默默丟資料', () => {
    const oldFile = buildBackupFile(emptyPayload(), 'zh-TW', '2026-08-01T00:00:00.000Z');
    oldFile.schemaVersion = CURRENT_BACKUP_SCHEMA_VERSION - 1;
    const result = migrateBackupFile(oldFile, {});
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error).toBe('unsupportedVersion');
  });
});

describe('summarizeBackupFile', () => {
  it('正確統計紀錄數與房間資產數', () => {
    const payload = emptyPayload();
    payload.records.waterEntries.push({ id: 'w1', date: '2026-08-01', amountMl: 500, createdAt: '' });
    payload.records.foodEntries.push({ id: 'f1', date: '2026-08-01', mealType: 'breakfast', items: [], createdAt: '' });
    payload.room.inventory.push('plant_small', 'wood_table');
    const file = buildBackupFile(payload, 'zh-TW', '2026-08-01T00:00:00.000Z');
    const summary = summarizeBackupFile(file);
    expect(summary.recordCount).toBe(2);
    expect(summary.roomAssetCount).toBe(2);
  });
});

describe('8. mergeRecordsPayload(合併模式,Record 依 id 去重)', () => {
  it('同一 id 只保留一筆(以匯入資料為準),不同 id 都保留', () => {
    const existing = emptyPayload().records;
    existing.waterEntries = [{ id: 'w1', date: '2026-08-01', amountMl: 250, createdAt: '' }];
    const imported = emptyPayload().records;
    imported.waterEntries = [
      { id: 'w1', date: '2026-08-01', amountMl: 999, createdAt: '' }, // 同 id,以匯入為準
      { id: 'w2', date: '2026-08-02', amountMl: 500, createdAt: '' },
    ];
    const merged = mergeRecordsPayload(existing, imported);
    expect(merged.waterEntries).toHaveLength(2);
    expect(merged.waterEntries.find((w) => w.id === 'w1')?.amountMl).toBe(999);
  });

  it('recoveryDayEntries 沒有 id,依 date 去重', () => {
    const existing = emptyPayload().records;
    existing.recoveryDayEntries = [{ date: '2026-08-01', reason: 'unwell' }];
    const imported = emptyPayload().records;
    imported.recoveryDayEntries = [{ date: '2026-08-01', reason: 'lowEnergy' }, { date: '2026-08-02', reason: 'sleepLack' }];
    const merged = mergeRecordsPayload(existing, imported);
    expect(merged.recoveryDayEntries).toHaveLength(2);
  });
});

describe('9. mergeWalletPayload(星願幣不可因合併而重複累加)', () => {
  it('balance 以匯入資料為準,不是兩邊相加', () => {
    const existing = { wallet: { balance: 300, dailyEarnedDate: '', dailyEarnedAmount: 0, claimedTaskIds: [], claimedEventKeys: [] } };
    const imported = { wallet: { balance: 500, dailyEarnedDate: '', dailyEarnedAmount: 0, claimedTaskIds: [], claimedEventKeys: [] } };
    const merged = mergeWalletPayload(existing, imported);
    expect(merged.wallet.balance).toBe(500); // 不是 800
  });

  it('claimedTaskIds／claimedEventKeys 用聯集合併,防重複發獎標記不會遺失', () => {
    const existing = { wallet: { balance: 0, dailyEarnedDate: '', dailyEarnedAmount: 0, claimedTaskIds: ['a'], claimedEventKeys: ['e1'] } };
    const imported = { wallet: { balance: 0, dailyEarnedDate: '', dailyEarnedAmount: 0, claimedTaskIds: ['b'], claimedEventKeys: ['e1'] } };
    const merged = mergeWalletPayload(existing, imported);
    expect(merged.wallet.claimedTaskIds.sort()).toEqual(['a', 'b']);
    expect(merged.wallet.claimedEventKeys).toEqual(['e1']);
  });
});

describe('10. mergeRoomPayload(合併不重複發放房間資產／購買紀錄)', () => {
  it('inventory 用聯集,不會因為合併而重複', () => {
    const existing = emptyPayload().room;
    existing.inventory = ['plant_small'];
    const imported = emptyPayload().room;
    imported.inventory = ['plant_small', 'wood_table'];
    const merged = mergeRoomPayload(existing, imported);
    expect(merged.inventory.sort()).toEqual(['plant_small', 'wood_table']);
  });

  it('purchases 依「品項+購買時間」去重,不會重複扣款的痕跡疊加成兩筆', () => {
    const existing = emptyPayload().room;
    existing.purchases = [{ itemId: 'plant_small', purchasedAt: '2026-08-01T00:00:00.000Z', price: 90 }];
    const imported = emptyPayload().room;
    imported.purchases = [{ itemId: 'plant_small', purchasedAt: '2026-08-01T00:00:00.000Z', price: 90 }];
    const merged = mergeRoomPayload(existing, imported);
    expect(merged.purchases).toHaveLength(1);
  });

  it('roomLayout 依 instanceId 去重', () => {
    const existing = emptyPayload().room;
    existing.roomLayout = [{ instanceId: 'i1', assetId: 'plant_small', x: 10, y: 10, scale: 1, flipX: false, layer: 0, placed: true }];
    const imported = emptyPayload().room;
    imported.roomLayout = [{ instanceId: 'i1', assetId: 'plant_small', x: 20, y: 20, scale: 1, flipX: false, layer: 0, placed: true }];
    const merged = mergeRoomPayload(existing, imported);
    expect(merged.roomLayout).toHaveLength(1);
    expect(merged.roomLayout[0].x).toBe(20); // 同 instanceId 以匯入為準
  });

  it('floorBackgroundId(地板背景專用槽位)以匯入為準,匯入沒有值時才退回既有值', () => {
    const existing = emptyPayload().room;
    existing.floorBackgroundId = 'wood_floor';
    const imported = emptyPayload().room;
    imported.floorBackgroundId = 'base_floor';
    expect(mergeRoomPayload(existing, imported).floorBackgroundId).toBe('base_floor');

    const importedWithoutValue = { ...emptyPayload().room, floorBackgroundId: undefined as unknown as string };
    expect(mergeRoomPayload(existing, importedWithoutValue).floorBackgroundId).toBe('wood_floor');
  });
});
