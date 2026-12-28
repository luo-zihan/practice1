import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import type {
  CravingEntry, CycleEntry, ExerciseEntry, FoodEntry, MeasurementEntry, MoodEntry, RecoveryDayEntry, SleepEntry, WaterEntry, WeightEntry,
} from '../types';
import type { DayMetrics } from '../services/taskService';
import { useUserStore } from './userStore';
import { useRoomStore } from './roomStore';
import { computeDurationMinutes } from '../utils/sleepInput';

interface FullnessEntry { id: string; date: string; createdAt: string }

/** 第一次成功寫入任何一種生活紀錄時,標記首筆資料時間並解鎖對應成就 */
function markFirstRecordIfNeeded() {
  const user = useUserStore.getState();
  if (!user.firstDataCreatedAt) {
    user.markFirstDataCreated();
    useRoomStore.getState().unlockAchievement('first_record');
  }
}

/** 運動時若選擇這些症狀,不得計入任務完成度的活動指標,需交由使用者尋求協助 */
export const DANGEROUS_EXERCISE_DISCOMFORT = ['chestPain', 'dizziness', 'breathingDifficulty'] as const;

interface RecordState {
  foodEntries: FoodEntry[];
  favoriteFoodIds: string[];
  fullnessEntries: FullnessEntry[];
  waterEntries: WaterEntry[];
  weightEntries: WeightEntry[];
  exerciseEntries: ExerciseEntry[];
  sleepEntries: SleepEntry[];
  moodEntries: MoodEntry[];
  cycleEntries: CycleEntry[];
  recoveryDayEntries: RecoveryDayEntry[];
  cravingEntries: CravingEntry[];
  measurementEntries: MeasurementEntry[];

  addFood: (e: Omit<FoodEntry, 'id' | 'createdAt'>) => FoodEntry;
  updateFood: (id: string, patch: Partial<FoodEntry>) => void;
  removeFood: (id: string) => void;
  toggleFavoriteFood: (foodId: string) => void;
  addFullness: (date: string) => void;
  addWater: (date: string, amountMl: number) => WaterEntry;
  undoLastWater: (date: string) => void;
  removeWater: (id: string) => void;
  addWeight: (e: Omit<WeightEntry, 'id'>) => WeightEntry;
  updateWeight: (id: string, patch: Partial<WeightEntry>) => void;
  removeWeight: (id: string) => void;
  addExercise: (e: Omit<ExerciseEntry, 'id' | 'createdAt'>) => ExerciseEntry;
  updateExercise: (id: string, patch: Partial<ExerciseEntry>) => void;
  removeExercise: (id: string) => void;
  addSleep: (e: Omit<SleepEntry, 'id'>) => SleepEntry;
  updateSleep: (id: string, patch: Partial<SleepEntry>) => void;
  removeSleep: (id: string) => void;
  addMood: (e: Omit<MoodEntry, 'id' | 'createdAt'>) => MoodEntry;
  removeMood: (id: string) => void;
  addCycleStart: (date: string) => void;
  addCycleEnd: (id: string, date: string, detail: Partial<CycleEntry>) => void;
  removeCycleEntry: (id: string) => void;
  addRecoveryDay: (e: RecoveryDayEntry) => void;
  addCraving: (e: Omit<CravingEntry, 'id' | 'createdAt'>) => CravingEntry;
  removeCraving: (id: string) => void;
  addMeasurement: (e: Omit<MeasurementEntry, 'id' | 'createdAt'>) => MeasurementEntry;
  removeMeasurement: (id: string) => void;

  getMetricsForDate: (date: string) => DayMetrics;
  hasValidActivityOnDate: (date: string) => boolean;
  resetAll: () => void;
}

const uid = () => `${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;

export const useRecordStore = create<RecordState>()(
  persist(
    (set, get) => ({
      foodEntries: [],
      favoriteFoodIds: [],
      fullnessEntries: [],
      waterEntries: [],
      weightEntries: [],
      exerciseEntries: [],
      sleepEntries: [],
      moodEntries: [],
      cycleEntries: [],
      recoveryDayEntries: [],
      cravingEntries: [],
      measurementEntries: [],

      addFood: (e) => {
        const entry: FoodEntry = { ...e, id: uid(), createdAt: new Date().toISOString() };
        set((s) => ({ foodEntries: [...s.foodEntries, entry] }));
        markFirstRecordIfNeeded();
        return entry;
      },
      updateFood: (id, patch) => set((s) => ({ foodEntries: s.foodEntries.map((f) => (f.id === id ? { ...f, ...patch } : f)) })),
      removeFood: (id) => set((s) => ({ foodEntries: s.foodEntries.filter((f) => f.id !== id) })),
      toggleFavoriteFood: (foodId) => set((s) => ({
        favoriteFoodIds: s.favoriteFoodIds.includes(foodId)
          ? s.favoriteFoodIds.filter((id) => id !== foodId)
          : [...s.favoriteFoodIds, foodId],
      })),
      addFullness: (date) => {
        set((s) => ({ fullnessEntries: [...s.fullnessEntries, { id: uid(), date, createdAt: new Date().toISOString() }] }));
        markFirstRecordIfNeeded();
      },

      addWater: (date, amountMl) => {
        const entry: WaterEntry = { id: uid(), date, amountMl, createdAt: new Date().toISOString() };
        set((s) => ({ waterEntries: [...s.waterEntries, entry] }));
        markFirstRecordIfNeeded();
        return entry;
      },
      undoLastWater: (date) => set((s) => {
        const todays = s.waterEntries.filter((w) => w.date === date);
        if (todays.length === 0) return s;
        const last = todays.reduce((a, b) => (a.createdAt > b.createdAt ? a : b));
        return { waterEntries: s.waterEntries.filter((w) => w.id !== last.id) };
      }),
      removeWater: (id) => set((s) => ({ waterEntries: s.waterEntries.filter((w) => w.id !== id) })),

      addWeight: (e) => {
        const entry: WeightEntry = { ...e, id: uid() };
        set((s) => ({ weightEntries: [...s.weightEntries, entry] }));
        markFirstRecordIfNeeded();
        return entry;
      },
      updateWeight: (id, patch) => set((s) => ({ weightEntries: s.weightEntries.map((w) => (w.id === id ? { ...w, ...patch } : w)) })),
      removeWeight: (id) => set((s) => ({ weightEntries: s.weightEntries.filter((w) => w.id !== id) })),

      addExercise: (e) => {
        const entry: ExerciseEntry = { ...e, id: uid(), createdAt: new Date().toISOString() };
        set((s) => ({ exerciseEntries: [...s.exerciseEntries, entry] }));
        markFirstRecordIfNeeded();
        return entry;
      },
      updateExercise: (id, patch) => set((s) => ({ exerciseEntries: s.exerciseEntries.map((e) => (e.id === id ? { ...e, ...patch } : e)) })),
      removeExercise: (id) => set((s) => ({ exerciseEntries: s.exerciseEntries.filter((e) => e.id !== id) })),
      addSleep: (e) => {
        const entry: SleepEntry = { ...e, id: uid() };
        set((s) => ({ sleepEntries: [...s.sleepEntries, entry] }));
        markFirstRecordIfNeeded();
        return entry;
      },
      updateSleep: (id, patch) => set((s) => ({ sleepEntries: s.sleepEntries.map((sl) => (sl.id === id ? { ...sl, ...patch } : sl)) })),
      removeSleep: (id) => set((s) => ({ sleepEntries: s.sleepEntries.filter((sl) => sl.id !== id) })),
      addMood: (e) => {
        const entry: MoodEntry = { ...e, id: uid(), createdAt: new Date().toISOString() };
        set((s) => ({ moodEntries: [...s.moodEntries, entry] }));
        markFirstRecordIfNeeded();
        return entry;
      },
      removeMood: (id) => set((s) => ({ moodEntries: s.moodEntries.filter((m) => m.id !== id) })),
      addCycleStart: (date) => {
        set((s) => ({ cycleEntries: [...s.cycleEntries, { id: uid(), startDate: date } as CycleEntry] }));
        markFirstRecordIfNeeded();
      },
      addCycleEnd: (id, date, detail) => set((s) => ({ cycleEntries: s.cycleEntries.map((c) => (c.id === id ? { ...c, endDate: date, ...detail } : c)) })),
      removeCycleEntry: (id) => set((s) => ({ cycleEntries: s.cycleEntries.filter((c) => c.id !== id) })),
      addRecoveryDay: (e) => set((s) => ({ recoveryDayEntries: [...s.recoveryDayEntries.filter((r) => r.date !== e.date), e] })),

      addCraving: (e) => {
        const entry: CravingEntry = { ...e, id: uid(), createdAt: new Date().toISOString() };
        set((s) => ({ cravingEntries: [...s.cravingEntries, entry] }));
        markFirstRecordIfNeeded();
        return entry;
      },
      removeCraving: (id) => set((s) => ({ cravingEntries: s.cravingEntries.filter((c) => c.id !== id) })),
      addMeasurement: (e) => {
        const entry: MeasurementEntry = { ...e, id: uid(), createdAt: new Date().toISOString() };
        set((s) => ({ measurementEntries: [...s.measurementEntries, entry] }));
        markFirstRecordIfNeeded();
        return entry;
      },
      removeMeasurement: (id) => set((s) => ({ measurementEntries: s.measurementEntries.filter((m) => m.id !== id) })),

      getMetricsForDate: (date) => {
        const s = get();
        const meals = s.foodEntries.filter((f) => f.date === date);
        const water = s.waterEntries.filter((w) => w.date === date);
        const exercises = s.exerciseEntries.filter((ex) => ex.date === date);
        const safeExercises = exercises.filter((ex) => !DANGEROUS_EXERCISE_DISCOMFORT.includes(ex.discomfort as typeof DANGEROUS_EXERCISE_DISCOMFORT[number]));
        const sleeps = s.sleepEntries.filter((sl) => sl.date === date);
        const moods = s.moodEntries.filter((m) => m.date === date);
        const weights = s.weightEntries.filter((w) => w.date === date);
        const fullness = s.fullnessEntries.filter((f) => f.date === date);
        const cycleEvents = s.cycleEntries.filter((c) => c.startDate === date || c.endDate === date).length;
        const cravings = s.cravingEntries.filter((c) => c.date === date).length;
        const measurements = s.measurementEntries.filter((m) => m.date === date).length;

        return {
          food: {
            mealCount: meals.filter((m) => m.mealType !== 'drink').length,
            drinkCount: meals.filter((m) => m.mealType === 'drink').length,
            fullnessCount: fullness.length,
          },
          water: {
            entryCount: water.length,
            totalMl: water.reduce((a, w) => a + w.amountMl, 0),
          },
          activity: {
            sessionCount3: safeExercises.filter((e) => e.minutes >= 3).length,
            sessionCount5: safeExercises.filter((e) => e.minutes >= 5).length,
            sessionCount10: safeExercises.filter((e) => e.minutes >= 10).length,
            minutesTotal: safeExercises.reduce((a, e) => a + e.minutes, 0),
          },
          sleep: {
            // 只算「主要睡眠」,小睡不能讓「記錄一次主要睡眠」這種任務被誤判完成
            loggedCount: sleeps.filter((sl) => (sl.sleepType ?? 'main') === 'main').length,
            mainDurationMinutes: (() => {
              const main = sleeps.find((sl) => (sl.sleepType ?? 'main') === 'main');
              return main ? computeDurationMinutes(main.sleepAt, main.wakeAt) : null;
            })(),
          },
          mood: { loggedCount: moods.length },
          weight: { loggedCount: weights.length },
          anyRecordCount: meals.length + water.length + exercises.length + sleeps.length + moods.length + weights.length + fullness.length + cycleEvents + cravings + measurements,
        };
      },

      hasValidActivityOnDate: (date) => {
        const m = get().getMetricsForDate(date);
        return m.anyRecordCount > 0;
      },

      resetAll: () => set({
        foodEntries: [], favoriteFoodIds: [], fullnessEntries: [], waterEntries: [], weightEntries: [], exerciseEntries: [],
        sleepEntries: [], moodEntries: [], cycleEntries: [], recoveryDayEntries: [],
        cravingEntries: [], measurementEntries: [],
      }),
    }),
    { name: 'wca:v1:records' }
  )
);
