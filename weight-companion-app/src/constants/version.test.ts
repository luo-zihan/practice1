import { describe, expect, it } from 'vitest';
import { APP_VERSION, CURRENT_BACKUP_SCHEMA_VERSION } from './version';
import { CURRENT_DATA_SCHEMA_VERSION } from '../services/storageService';
import { buildBackupFile } from '../services/backupService';

describe('17. App 版本資訊來自單一來源', () => {
  it('APP_VERSION／CURRENT_BACKUP_SCHEMA_VERSION 是單一常數,型別正確', () => {
    expect(typeof APP_VERSION).toBe('string');
    expect(APP_VERSION.length).toBeGreaterThan(0);
    expect(typeof CURRENT_BACKUP_SCHEMA_VERSION).toBe('number');
    expect(CURRENT_BACKUP_SCHEMA_VERSION).toBeGreaterThan(0);
  });

  it('資料 schema 版本沿用既有 storageService,不是另一個寫死的數字', () => {
    expect(typeof CURRENT_DATA_SCHEMA_VERSION).toBe('number');
    expect(CURRENT_DATA_SCHEMA_VERSION).toBeGreaterThan(0);
  });

  it('備份檔案的 appVersion／schemaVersion 直接引用同一組常數,不會各自硬編碼', () => {
    const file = buildBackupFile(
      {
        user: { onboardingComplete: false, ageConfirmed18: false, draft: {} },
        settings: {
          language: 'zh-TW', theme: 'system', unitWeight: 'kg', catTone: 'gentle', reduceMotion: false, calorieMode: 'range',
          customCalorieNote: '', waterGoalMl: 2000,
          trackingEnabled: { food: true, water: true, weight: true, exercise: true, sleep: true, mood: true, cycle: true },
          quickRecordButtons: [],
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
        wallet: { wallet: { balance: 0, dailyEarnedDate: '', dailyEarnedAmount: 0, claimedTaskIds: [], claimedEventKeys: [] } },
        room: {
          inventory: [], purchases: [], roomLayout: [], floorBackgroundId: 'base_floor', catAccessoryId: null, achievementsUnlocked: {}, hasArrangedRoomOnce: false,
        },
        safety: { underweightAcknowledgements: [] },
      },
      'zh-TW',
      '2026-08-01T00:00:00.000Z'
    );
    expect(file.appVersion).toBe(APP_VERSION);
    expect(file.schemaVersion).toBe(CURRENT_BACKUP_SCHEMA_VERSION);
  });
});
