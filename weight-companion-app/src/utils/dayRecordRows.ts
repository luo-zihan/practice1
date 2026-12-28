import type { ExerciseEntry, FoodEntry, SleepEntry, WaterEntry, WeightEntry } from '../types';
import { formatLocalTimeInputValue } from '../services/dateUtil';
import { kgToDisplayWeight } from '../services/unitUtil';
import { computeDurationMinutes, splitDurationLabel } from './sleepInput';

export type ManagedCategory = 'food' | 'water' | 'weight' | 'activity' | 'sleep';

export interface ManagedRow {
  id: string;
  category: ManagedCategory;
  categoryLabel: string;
  summary: string;
  /** 沒有值代表這個類型目前沒有安全的編輯入口,列表只顯示刪除,不建立半套表單(見 DayRecordManager 說明) */
  editRoute?: string;
}

export interface DayRecordSource {
  foodEntries: FoodEntry[];
  waterEntries: WaterEntry[];
  weightEntries: WeightEntry[];
  exerciseEntries: ExerciseEntry[];
  sleepEntries: SleepEntry[];
}

export type Translate = (key: string, params?: Record<string, string | number>) => string;

/**
 * 日曆日期詳情頁「編輯歷史」的資料組裝:只依傳入的 date 過濾各 store 的紀錄(不同日期的資料
 * 完全不會出現在結果中,天然不會誤刪其他日期),回傳的每一列都是純資料(id/類型/摘要文字/編輯路由),
 * 不含任何 UI——方便獨立測試,也讓 DayRecordManager.tsx 只需要負責畫面與互動。
 */
export function buildDayRecordRows(date: string, source: DayRecordSource, t: Translate, unitWeight: 'kg' | 'lb'): ManagedRow[] {
  const rows: ManagedRow[] = [];

  source.foodEntries.filter((f) => f.date === date).forEach((f) => {
    rows.push({
      id: f.id,
      category: 'food',
      categoryLabel: t('calendar.dayDetail.food'),
      summary: `${t(`record.meal.${f.mealType}`)} · ${f.items.length}`,
      editRoute: `/record/food?date=${date}&editId=${f.id}`,
    });
  });

  source.waterEntries.filter((w) => w.date === date).forEach((w) => {
    rows.push({
      id: w.id,
      category: 'water',
      categoryLabel: t('calendar.dayDetail.water'),
      summary: `${w.amountMl} ml · ${formatLocalTimeInputValue(new Date(w.createdAt))}`,
      // 喝水目前沒有可安全沿用的編輯入口(既有表單只有預設量按鈕,沒有針對單筆紀錄的欄位可編輯),
      // 本輪只支援刪除,不建立半套表單,所以不給 editRoute
    });
  });

  source.weightEntries.filter((w) => w.date === date).forEach((w) => {
    rows.push({
      id: w.id,
      category: 'weight',
      categoryLabel: t('calendar.dayDetail.weight'),
      summary: `${kgToDisplayWeight(w.weightKg, unitWeight).toFixed(1)} ${unitWeight} · ${w.time} · ${t(`record.weight.context.${w.context}`)}`,
      editRoute: `/record/weight?date=${date}&editId=${w.id}`,
    });
  });

  source.exerciseEntries.filter((e) => e.date === date).forEach((e) => {
    rows.push({
      id: e.id,
      category: 'activity',
      categoryLabel: t('calendar.dayDetail.activity'),
      summary: `${t(`record.exercise.type.${e.type}`)} · ${e.minutes}${t('common.minutes')}`,
      editRoute: `/record/exercise?date=${date}&editId=${e.id}`,
    });
  });

  source.sleepEntries.filter((s) => s.date === date).forEach((s) => {
    const mins = computeDurationMinutes(s.sleepAt, s.wakeAt);
    const label = mins != null ? splitDurationLabel(mins) : null;
    rows.push({
      id: s.id,
      category: 'sleep',
      categoryLabel: t('calendar.dayDetail.sleep'),
      summary: `${t(`record.sleep.type.${s.sleepType ?? 'main'}`)}${label ? ` · ${t('record.sleep.durationFormat', { hours: label.hours, minutes: label.minutes })}` : ''}`,
      editRoute: `/record/sleep?date=${date}&editId=${s.id}`,
    });
  });

  return rows;
}
