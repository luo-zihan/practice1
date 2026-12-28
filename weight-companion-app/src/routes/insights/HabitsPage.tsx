import { InsightsLayout } from './InsightsLayout';
import { SegmentedControl } from '../../components/forms';
import { useI18n } from '../../i18n';
import { useChallengeStore } from '../../stores/challengeStore';
import { useRecordStore } from '../../stores/recordStore';
import { useSettingsStore } from '../../stores/settingsStore';
import { useInsightsPeriod } from '../../hooks/useInsightsPeriod';
import { distinctDateCount, evaluateTrendReadiness, type TrendReadiness } from '../../utils/insightsTrend';
import { offsetDateStr } from '../../services/dateUtil';
import { averageMainDurationMinutes, averageMainSleepQuality, daysWithMainSleep } from '../../utils/sleepStats';
import { splitDurationLabel } from '../../utils/sleepInput';
import {
  computeActivityStats, computeFoodStats, computeWaterStats, computeWeightRecordDays,
} from '../../utils/insightsStats';
import type { ExerciseEntry, FoodEntry, SleepEntry, WaterEntry, WeightEntry } from '../../types';

function trendNoteKey(readiness: TrendReadiness): string {
  if (!readiness.hasAnyData) return 'insights.habits.trend.none';
  if (readiness.canShowSevenDayAverage) return 'insights.habits.trend.sevenDayAvg';
  if (readiness.canShowPreliminaryTrend) return 'insights.habits.trend.preliminary';
  if (readiness.canShowSimpleDiff) return 'insights.habits.trend.simpleDiff';
  return 'insights.habits.trend.singleValue';
}

function HabitCategoryCard({
  categoryLabel, trackingOn, recorded, total, factText,
}: {
  categoryLabel: string; trackingOn: boolean; recorded: number; total: number; factText: string | null;
}) {
  const { t } = useI18n();
  const readiness = evaluateTrendReadiness(recorded, total);
  const pct = total > 0 ? Math.round((recorded / total) * 100) : 0;

  return (
    <div className="card stack">
      <div className="font-bold text-sm">{categoryLabel}</div>
      {!trackingOn ? (
        <div className="text-sm text-muted">{t('insights.state.trackingOff')}</div>
      ) : (
        <>
          <div className="row-between text-sm">
            <span className="text-muted">{t('insights.habits.recordedDaysLabel')}</span>
            <span className="font-bold">{t('insights.value.daysFraction', { num: recorded, denom: total })}（{pct}%）</span>
          </div>
          {!readiness.hasAnyData ? (
            <div className="text-sm text-muted">{t('insights.habits.trend.none')}</div>
          ) : (
            <div className="text-sm">
              {t('insights.habits.recordedIntro', { days: total, recorded, category: categoryLabel })}
              {factText ? `，${factText}` : ''}。{t(trendNoteKey(readiness))}
            </div>
          )}
        </>
      )}
    </div>
  );
}

/** 睡眠專用統計卡:固定顯示近 7 天／近 30 天平均「主要睡眠」時長,不受頁面上方的期間切換影響。 */
function SleepStatsCard({ last7Entries, last30Entries }: { last7Entries: SleepEntry[]; last30Entries: SleepEntry[] }) {
  const { t } = useI18n();
  const avg7 = averageMainDurationMinutes(last7Entries);
  const avg30 = averageMainDurationMinutes(last30Entries);
  const days30 = daysWithMainSleep(last30Entries);
  const avgQuality = averageMainSleepQuality(last30Entries);
  const hasAnyData = avg7 != null || avg30 != null;

  return (
    <div className="card stack">
      <div className="font-bold text-sm">{t('calendar.dayDetail.sleep')}</div>
      {!hasAnyData ? (
        <div className="text-sm text-muted">{t('record.sleep.emptyState')}</div>
      ) : (
        <>
          <div className="row-between text-sm">
            <span className="text-muted">{t('record.sleep.avg7d')}</span>
            <span className="font-bold">
              {avg7 != null ? t('record.sleep.durationFormat', splitDurationLabel(avg7)) : t('bmi.insufficientData')}
            </span>
          </div>
          <div className="row-between text-sm">
            <span className="text-muted">{t('record.sleep.avg30d')}</span>
            <span className="font-bold">
              {avg30 != null ? t('record.sleep.durationFormat', splitDurationLabel(avg30)) : t('bmi.insufficientData')}
            </span>
          </div>
          <div className="row-between text-sm">
            <span className="text-muted">{t('record.sleep.daysWithMainSleep')}</span>
            <span className="font-bold">{days30}</span>
          </div>
          {avgQuality != null && (
            <div className="row-between text-sm">
              <span className="text-muted">{t('record.sleep.avgQuality')}</span>
              <span className="font-bold">{avgQuality}</span>
            </div>
          )}
        </>
      )}
    </div>
  );
}

function StatRow({ label, value }: { label: string; value: string | number }) {
  return (
    <div className="row-between text-sm">
      <span className="text-muted">{label}</span>
      <span className="font-bold">{value}</span>
    </div>
  );
}

/** 飲水專用統計卡:近 7 天／近 30 天有紀錄天數、平均每日 ml、(有正式目標時)達標天數 */
function WaterStatsCard({ last7Entries, last30Entries, goalMl }: { last7Entries: WaterEntry[]; last30Entries: WaterEntry[]; goalMl: number }) {
  const { t } = useI18n();
  const s7 = computeWaterStats(last7Entries, goalMl);
  const s30 = computeWaterStats(last30Entries, goalMl);
  const hasAny = s7.daysWithRecord > 0 || s30.daysWithRecord > 0;

  return (
    <div className="card stack">
      <div className="font-bold text-sm">{t('calendar.dayDetail.water')}</div>
      {!hasAny ? (
        <div className="text-sm text-muted">{t('insights.state.emptyTrend')}</div>
      ) : (
        <>
          <div className="text-xs text-muted">{t('insights.habits.last7d')}</div>
          <StatRow label={t('insights.habits.daysWithRecord')} value={s7.daysWithRecord} />
          <StatRow label={t('insights.habits.avgPerDay')} value={s7.avgMlPerDay != null ? `${s7.avgMlPerDay} ml` : t('bmi.insufficientData')} />
          {s7.goalMetDays != null && <StatRow label={t('insights.habits.goalMetDays')} value={s7.goalMetDays} />}
          <div className="text-xs text-muted" style={{ marginTop: 4 }}>{t('insights.habits.last30d')}</div>
          <StatRow label={t('insights.habits.daysWithRecord')} value={s30.daysWithRecord} />
          <StatRow label={t('insights.habits.avgPerDay')} value={s30.avgMlPerDay != null ? `${s30.avgMlPerDay} ml` : t('bmi.insufficientData')} />
          {s30.goalMetDays != null && <StatRow label={t('insights.habits.goalMetDays')} value={s30.goalMetDays} />}
        </>
      )}
    </div>
  );
}

/** 飲食專用統計卡:近 7 天／近 30 天有紀錄天數、平均每日主要餐次數、完成兩個主要餐次的天數 */
function FoodStatsCard({ last7Entries, last30Entries }: { last7Entries: FoodEntry[]; last30Entries: FoodEntry[] }) {
  const { t } = useI18n();
  const s7 = computeFoodStats(last7Entries);
  const s30 = computeFoodStats(last30Entries);
  const hasAny = s7.daysWithRecord > 0 || s30.daysWithRecord > 0;

  return (
    <div className="card stack">
      <div className="font-bold text-sm">{t('calendar.dayDetail.food')}</div>
      {!hasAny ? (
        <div className="text-sm text-muted">{t('insights.state.emptyTrend')}</div>
      ) : (
        <>
          <div className="text-xs text-muted">{t('insights.habits.last7d')}</div>
          <StatRow label={t('insights.habits.daysWithRecord')} value={s7.daysWithRecord} />
          <StatRow label={t('insights.habits.food.avgMainMeals')} value={s7.avgMainMealsPerDay ?? t('bmi.insufficientData')} />
          <StatRow label={t('insights.habits.food.twoMealDays')} value={s7.twoMainMealDays} />
          <div className="text-xs text-muted" style={{ marginTop: 4 }}>{t('insights.habits.last30d')}</div>
          <StatRow label={t('insights.habits.daysWithRecord')} value={s30.daysWithRecord} />
          <StatRow label={t('insights.habits.food.avgMainMeals')} value={s30.avgMainMealsPerDay ?? t('bmi.insufficientData')} />
          <StatRow label={t('insights.habits.food.twoMealDays')} value={s30.twoMainMealDays} />
        </>
      )}
    </div>
  );
}

/** 活動專用統計卡:近 7 天／近 30 天有紀錄天數、累積分鐘數、平均每日分鐘數 */
function ActivityStatsCard({ last7Entries, last30Entries }: { last7Entries: ExerciseEntry[]; last30Entries: ExerciseEntry[] }) {
  const { t } = useI18n();
  const s7 = computeActivityStats(last7Entries);
  const s30 = computeActivityStats(last30Entries);
  const hasAny = s7.daysWithRecord > 0 || s30.daysWithRecord > 0;

  return (
    <div className="card stack">
      <div className="font-bold text-sm">{t('calendar.dayDetail.activity')}</div>
      {!hasAny ? (
        <div className="text-sm text-muted">{t('insights.state.emptyTrend')}</div>
      ) : (
        <>
          <div className="text-xs text-muted">{t('insights.habits.last7d')}</div>
          <StatRow label={t('insights.habits.daysWithRecord')} value={s7.daysWithRecord} />
          <StatRow label={t('insights.habits.activity.totalMinutes')} value={s7.totalMinutes} />
          <StatRow label={t('insights.habits.avgPerDay')} value={s7.avgMinutesPerDay != null ? s7.avgMinutesPerDay : t('bmi.insufficientData')} />
          <div className="text-xs text-muted" style={{ marginTop: 4 }}>{t('insights.habits.last30d')}</div>
          <StatRow label={t('insights.habits.daysWithRecord')} value={s30.daysWithRecord} />
          <StatRow label={t('insights.habits.activity.totalMinutes')} value={s30.totalMinutes} />
          <StatRow label={t('insights.habits.avgPerDay')} value={s30.avgMinutesPerDay != null ? s30.avgMinutesPerDay : t('bmi.insufficientData')} />
        </>
      )}
    </div>
  );
}

/** 體重專用統計卡:近 7 天／近 30 天「紀錄天數」,同一天多筆體重只算一天 */
function WeightStatsCard({ last7Entries, last30Entries }: { last7Entries: WeightEntry[]; last30Entries: WeightEntry[] }) {
  const { t } = useI18n();
  const days7 = computeWeightRecordDays(last7Entries);
  const days30 = computeWeightRecordDays(last30Entries);
  const hasAny = days7 > 0 || days30 > 0;

  return (
    <div className="card stack">
      <div className="font-bold text-sm">{t('insights.habits.weight.title')}</div>
      {!hasAny ? (
        <div className="text-sm text-muted">{t('insights.state.emptyTrend')}</div>
      ) : (
        <>
          <StatRow label={t('insights.habits.last7d')} value={days7} />
          <StatRow label={t('insights.habits.last30d')} value={days30} />
        </>
      )}
    </div>
  );
}

export default function HabitsPage() {
  const { t } = useI18n();
  const challenge = useChallengeStore((s) => s.challenge);
  const { period, setPeriod, dates } = useInsightsPeriod(challenge?.startDate);
  const dateSet = new Set(dates);
  const trackingEnabled = useSettingsStore((s) => s.trackingEnabled);
  const waterGoalMl = useSettingsStore((s) => s.waterGoalMl);

  // 過濾放在 render body(而非 selector 內),避免 selector 每次回傳新陣列造成無限重render
  const foodEntriesAll = useRecordStore((s) => s.foodEntries);
  const waterEntriesAll = useRecordStore((s) => s.waterEntries);
  const exerciseEntriesAll = useRecordStore((s) => s.exerciseEntries);
  const sleepEntriesAll = useRecordStore((s) => s.sleepEntries);
  const weightEntriesAll = useRecordStore((s) => s.weightEntries);
  const moodEntriesAll = useRecordStore((s) => s.moodEntries);

  const foodEntries = foodEntriesAll.filter((f) => dateSet.has(f.date));
  const waterEntries = waterEntriesAll.filter((w) => dateSet.has(w.date));
  const exerciseEntries = exerciseEntriesAll.filter((e) => dateSet.has(e.date));
  const sleepEntries = sleepEntriesAll.filter((sl) => dateSet.has(sl.date));
  const moodEntries = moodEntriesAll.filter((m) => dateSet.has(m.date));

  // 五項專用統計卡固定用「近 7 天／近 30 天」,和上面依 period 切換的其他類別卡片是兩套獨立區間
  const last7DateSet = new Set(Array.from({ length: 7 }, (_, i) => offsetDateStr(-6 + i)));
  const last30DateSet = new Set(Array.from({ length: 30 }, (_, i) => offsetDateStr(-29 + i)));
  const last7SleepEntries = sleepEntriesAll.filter((sl) => last7DateSet.has(sl.date));
  const last30SleepEntries = sleepEntriesAll.filter((sl) => last30DateSet.has(sl.date));
  const last7WaterEntries = waterEntriesAll.filter((w) => last7DateSet.has(w.date));
  const last30WaterEntries = waterEntriesAll.filter((w) => last30DateSet.has(w.date));
  const last7FoodEntries = foodEntriesAll.filter((f) => last7DateSet.has(f.date));
  const last30FoodEntries = foodEntriesAll.filter((f) => last30DateSet.has(f.date));
  const last7ExerciseEntries = exerciseEntriesAll.filter((e) => last7DateSet.has(e.date));
  const last30ExerciseEntries = exerciseEntriesAll.filter((e) => last30DateSet.has(e.date));
  const last7WeightEntries = weightEntriesAll.filter((w) => last7DateSet.has(w.date));
  const last30WeightEntries = weightEntriesAll.filter((w) => last30DateSet.has(w.date));

  const foodDays = distinctDateCount(foodEntries, (f) => f.date);
  const waterDays = distinctDateCount(waterEntries, (w) => w.date);
  const exerciseDays = distinctDateCount(exerciseEntries, (e) => e.date);
  const sleepDays = distinctDateCount(sleepEntries, (s) => s.date);
  const moodDays = distinctDateCount(moodEntries, (m) => m.date);

  const totalWaterMl = waterEntries.reduce((a, w) => a + w.amountMl, 0);
  const avgWaterMl = waterDays > 0 ? Math.round(totalWaterMl / waterDays) : 0;
  const totalExerciseMin = exerciseEntries.reduce((a, e) => a + e.minutes, 0);
  // quality 是選填欄位,只能用「有填品質」的紀錄計算平均,不能直接加總(否則缺值會讓結果變 NaN)
  const sleepQualities = sleepEntries.map((s) => s.quality).filter((q): q is 1 | 2 | 3 | 4 | 5 => q != null);
  const avgSleepQuality = sleepQualities.length > 0 ? (sleepQualities.reduce((a, q) => a + q, 0) / sleepQualities.length).toFixed(1) : '0';

  const moodTagCounts: Record<string, number> = {};
  moodEntries.forEach((m) => m.tags.forEach((tag) => { moodTagCounts[tag] = (moodTagCounts[tag] ?? 0) + 1; }));
  const topMoodTag = Object.entries(moodTagCounts).sort((a, b) => b[1] - a[1])[0]?.[0];

  return (
    <InsightsLayout>
      <SegmentedControl
        ariaLabel="period"
        value={period}
        onChange={setPeriod}
        options={[
          { value: '7d', label: t('insights.period.7d') },
          { value: '30d', label: t('insights.period.30d') },
          { value: 'all', label: t('insights.period.all') },
        ]}
      />

      <HabitCategoryCard
        categoryLabel={t('calendar.dayDetail.food')}
        trackingOn={trackingEnabled.food}
        recorded={foodDays}
        total={dates.length}
        factText={foodEntries.length > 0 ? t('insights.habits.food.fact', { count: foodEntries.length }) : null}
      />
      {trackingEnabled.food && <FoodStatsCard last7Entries={last7FoodEntries} last30Entries={last30FoodEntries} />}

      <HabitCategoryCard
        categoryLabel={t('calendar.dayDetail.water')}
        trackingOn={trackingEnabled.water}
        recorded={waterDays}
        total={dates.length}
        factText={waterDays > 0 ? t('insights.habits.water.fact', { avg: avgWaterMl }) : null}
      />
      {trackingEnabled.water && <WaterStatsCard last7Entries={last7WaterEntries} last30Entries={last30WaterEntries} goalMl={waterGoalMl} />}

      <HabitCategoryCard
        categoryLabel={t('calendar.dayDetail.activity')}
        trackingOn={trackingEnabled.exercise}
        recorded={exerciseDays}
        total={dates.length}
        factText={exerciseDays > 0 ? t('insights.habits.exercise.fact', { minutes: totalExerciseMin }) : null}
      />
      {trackingEnabled.exercise && <ActivityStatsCard last7Entries={last7ExerciseEntries} last30Entries={last30ExerciseEntries} />}

      <HabitCategoryCard
        categoryLabel={t('calendar.dayDetail.sleep')}
        trackingOn={trackingEnabled.sleep}
        recorded={sleepDays}
        total={dates.length}
        factText={sleepQualities.length > 0 ? t('insights.habits.sleep.fact', { avg: avgSleepQuality }) : null}
      />
      {trackingEnabled.sleep && <SleepStatsCard last7Entries={last7SleepEntries} last30Entries={last30SleepEntries} />}

      <WeightStatsCard last7Entries={last7WeightEntries} last30Entries={last30WeightEntries} />

      <HabitCategoryCard
        categoryLabel={t('calendar.dayDetail.mood')}
        trackingOn={trackingEnabled.mood}
        recorded={moodDays}
        total={dates.length}
        factText={topMoodTag ? t('insights.habits.mood.fact', { mood: t(`record.mood.${topMoodTag}`) }) : null}
      />
    </InsightsLayout>
  );
}
