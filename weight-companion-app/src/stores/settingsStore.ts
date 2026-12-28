import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import type { CatTone, Language, ThemeMode, UnitWeight } from '../types';

export type CalorieMode = 'range' | 'loggedOnly' | 'hidden' | 'custom';
export type QuickRecordKey = 'food' | 'water' | 'weight' | 'exercise' | 'sleep' | 'mood' | 'cycle' | 'more';

export interface NotificationSettings {
  generalEnabled: boolean;
  waterEnabled: boolean;
  dndEnabled: boolean;
  dndStart: string; // "23:00"
  dndEnd: string; // "08:00"
  mergeNotifications: boolean;
  sensitivePreview: boolean;
}

interface SettingsState {
  language: Language;
  theme: ThemeMode;
  unitWeight: UnitWeight;
  catTone: CatTone;
  reduceMotion: boolean;
  calorieMode: CalorieMode;
  customCalorieNote: string;
  waterGoalMl: number;
  trackingEnabled: {
    food: boolean; water: boolean; weight: boolean; exercise: boolean; sleep: boolean; mood: boolean; cycle: boolean;
  };
  quickRecordButtons: QuickRecordKey[];
  notifications: NotificationSettings;

  setLanguage: (l: Language) => void;
  setTheme: (t: ThemeMode) => void;
  setUnitWeight: (u: UnitWeight) => void;
  setCatTone: (c: CatTone) => void;
  setReduceMotion: (v: boolean) => void;
  setCalorieMode: (m: CalorieMode) => void;
  setWaterGoalMl: (v: number) => void;
  toggleTracking: (key: keyof SettingsState['trackingEnabled']) => void;
  setQuickRecordButtons: (keys: QuickRecordKey[]) => void;
  updateNotifications: (patch: Partial<NotificationSettings>) => void;
  resetAll: () => void;
}

const defaultNotifications: NotificationSettings = {
  generalEnabled: true,
  waterEnabled: true,
  dndEnabled: true,
  dndStart: '23:00',
  dndEnd: '08:00',
  mergeNotifications: true,
  sensitivePreview: false,
};

const initial = {
  language: 'zh-TW' as Language,
  theme: 'system' as ThemeMode,
  unitWeight: 'kg' as UnitWeight,
  catTone: 'gentle' as CatTone,
  reduceMotion: false,
  calorieMode: 'range' as CalorieMode,
  customCalorieNote: '',
  waterGoalMl: 2000,
  trackingEnabled: { food: true, water: true, weight: true, exercise: true, sleep: true, mood: true, cycle: true },
  quickRecordButtons: ['food', 'water', 'weight', 'exercise', 'more'] as QuickRecordKey[],
  notifications: defaultNotifications,
};

export const useSettingsStore = create<SettingsState>()(
  persist(
    (set) => ({
      ...initial,
      setLanguage: (l) => set({ language: l }),
      setTheme: (t) => set({ theme: t }),
      setUnitWeight: (u) => set({ unitWeight: u }),
      setCatTone: (c) => set({ catTone: c }),
      setReduceMotion: (v) => set({ reduceMotion: v }),
      setCalorieMode: (m) => set({ calorieMode: m }),
      setWaterGoalMl: (v) => set({ waterGoalMl: v }),
      toggleTracking: (key) => set((s) => ({ trackingEnabled: { ...s.trackingEnabled, [key]: !s.trackingEnabled[key] } })),
      setQuickRecordButtons: (keys) => set({ quickRecordButtons: keys }),
      updateNotifications: (patch) => set((s) => ({ notifications: { ...s.notifications, ...patch } })),
      resetAll: () => set({ ...initial }),
    }),
    { name: 'wca:v1:settings' }
  )
);
