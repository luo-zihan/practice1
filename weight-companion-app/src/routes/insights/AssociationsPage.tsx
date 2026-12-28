import { InsightsLayout } from './InsightsLayout';
import { AssociationCard } from '../../components/cards';
import { useI18n } from '../../i18n';
import { useRecordStore } from '../../stores/recordStore';
import { useTaskStore } from '../../stores/taskStore';
import { useSettingsStore } from '../../stores/settingsStore';
import {
  activityVsSameDaySleepQuality, mainMealVsSameDayParticipation, sleepDurationVsNextDayActivity,
  sleepQualityVsNextDayMainCompletion, waterGoalVsSameDayMainCompletion, type AssociationResult,
} from '../../utils/associationStats';

type CompareKind = 'numeric' | 'boolean';

function formatMinutes(value: number, t: (k: string, p?: Record<string, string | number>) => string): string {
  return `${Math.round(value)} ${t('common.minutes')}`;
}
function formatPercent(value: number): string {
  return `${Math.round(value * 100)}%`;
}
function formatQuality(value: number): string {
  return `${value.toFixed(1)}/5`;
}

function AssociationInsightCard({
  titleKey, predictorKey, outcomeKey, kind, result, formatOutcome,
}: {
  titleKey: string; predictorKey: string; outcomeKey: string; kind: CompareKind;
  result: AssociationResult | null; formatOutcome: (v: number) => string;
}) {
  const { t } = useI18n();
  const predictorLabel = t(predictorKey);
  const outcomeLabel = t(outcomeKey);

  if (!result) {
    return (
      <div className="card stack">
        <div className="font-bold text-sm">{t(titleKey)}</div>
        <div className="text-sm text-muted">{t('insights.association.threshold')}</div>
      </div>
    );
  }

  const templateKey = kind === 'numeric' ? 'insights.association.compareTemplateNumeric' : 'insights.association.compareTemplateBoolean';
  const compareText = t(templateKey, {
    predictorLabel,
    outcomeLabel,
    higherCount: result.higherGroupSize,
    higherValueText: formatOutcome(result.higherGroupAvgOutcome),
    lowerCount: result.lowerGroupSize,
    lowerValueText: formatOutcome(result.lowerGroupAvgOutcome),
  });

  return (
    <AssociationCard
      titleKey={titleKey}
      fact={compareText}
      pattern={t('insights.association.pairCount', { count: result.pairCount })}
      limitation={t('insights.association.limitationText')}
      suggestion={t('insights.association.keepLogging')}
    />
  );
}

export default function AssociationsPage() {
  const { t } = useI18n();
  const dayStatusMap = useTaskStore((s) => s.dayStatus);
  const sleepEntries = useRecordStore((s) => s.sleepEntries);
  const exerciseEntries = useRecordStore((s) => s.exerciseEntries);
  const waterEntries = useRecordStore((s) => s.waterEntries);
  const foodEntries = useRecordStore((s) => s.foodEntries);
  const waterGoalMl = useSettingsStore((s) => s.waterGoalMl);

  const sleepActivity = sleepDurationVsNextDayActivity(sleepEntries, exerciseEntries);
  const sleepCompletion = sleepQualityVsNextDayMainCompletion(sleepEntries, dayStatusMap);
  const waterCompletion = waterGoalVsSameDayMainCompletion(waterEntries, dayStatusMap, waterGoalMl);
  const mealParticipation = mainMealVsSameDayParticipation(foodEntries, dayStatusMap);
  const activitySleep = activityVsSameDaySleepQuality(exerciseEntries, sleepEntries);

  return (
    <InsightsLayout>
      <AssociationInsightCard
        titleKey="insights.association.sleepActivity.title"
        predictorKey="insights.association.sleepActivity.predictor"
        outcomeKey="insights.association.sleepActivity.outcome"
        kind="numeric"
        result={sleepActivity}
        formatOutcome={(v) => formatMinutes(v, t)}
      />
      <AssociationInsightCard
        titleKey="insights.association.sleepCompletion.title"
        predictorKey="insights.association.sleepCompletion.predictor"
        outcomeKey="insights.association.sleepCompletion.outcome"
        kind="numeric"
        result={sleepCompletion}
        formatOutcome={formatPercent}
      />
      <AssociationInsightCard
        titleKey="insights.association.waterCompletion.title"
        predictorKey="insights.association.waterCompletion.predictor"
        outcomeKey="insights.association.waterCompletion.outcome"
        kind="boolean"
        result={waterCompletion}
        formatOutcome={formatPercent}
      />
      <AssociationInsightCard
        titleKey="insights.association.mealParticipation.title"
        predictorKey="insights.association.mealParticipation.predictor"
        outcomeKey="insights.association.mealParticipation.outcome"
        kind="boolean"
        result={mealParticipation}
        formatOutcome={formatPercent}
      />
      <AssociationInsightCard
        titleKey="insights.association.activitySleep.title"
        predictorKey="insights.association.activitySleep.predictor"
        outcomeKey="insights.association.activitySleep.outcome"
        kind="numeric"
        result={activitySleep}
        formatOutcome={formatQuality}
      />
    </InsightsLayout>
  );
}
