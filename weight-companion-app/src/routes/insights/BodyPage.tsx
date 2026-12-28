import { useNavigate } from 'react-router-dom';
import { InsightsLayout } from './InsightsLayout';
import { TrendChart } from '../../components/charts';
import { EmptyState } from '../../components/feedback';
import { SegmentedControl } from '../../components/forms';
import { PrimaryButton } from '../../components/buttons';
import { useI18n } from '../../i18n';
import { useRecordStore } from '../../stores/recordStore';
import { useSettingsStore } from '../../stores/settingsStore';
import { useUserStore } from '../../stores/userStore';
import { useChallengeStore } from '../../stores/challengeStore';
import { useSafetyStore } from '../../stores/safetyStore';
import { useInsightsPeriod } from '../../hooks/useInsightsPeriod';
import { formatWeightDifference, kgToDisplayWeight, latestWeightKg } from '../../services/unitUtil';
import {
  calculateBMI, calculateNormalWeightRange, calculateWeightToNormalUpperBound, classifyAdultBMI,
  evaluateTargetWeightStatus, pickTargetSummaryMessageKey,
} from '../../utils/bmi';
import { isUnderweightGoalAcknowledgementValid } from '../../utils/underweightAcknowledgement';
import { distinctDateCount, evaluateTrendReadiness, hasAnyBodyProfileData } from '../../utils/insightsTrend';

export default function BodyPage() {
  const navigate = useNavigate();
  const { t, lang } = useI18n();
  const weightEntriesAll = useRecordStore((s) => s.weightEntries);
  const unitWeight = useSettingsStore((s) => s.unitWeight);
  const heightCm = useUserStore((s) => s.heightCm);
  const challenge = useChallengeStore((s) => s.challenge);
  const latestAck = useSafetyStore((s) => s.latestAcknowledgement());
  const { period, setPeriod, dates } = useInsightsPeriod(challenge?.startDate);

  const currentWeightKg = latestWeightKg(weightEntriesAll);
  const targetWeightKg = challenge?.targetWeightKg;
  const hasProfileData = hasAnyBodyProfileData(heightCm, currentWeightKg, targetWeightKg);

  if (!hasProfileData) {
    return (
      <InsightsLayout>
        <EmptyState
          icon="⚖️"
          title={t('insights.body.emptyTitle')}
          body={t('insights.body.emptyBody')}
          action={<PrimaryButton style={{ width: 'auto' }} onClick={() => navigate('/record/weight')}>{t('insights.body.emptyAction')}</PrimaryButton>}
        />
      </InsightsLayout>
    );
  }

  const bmi = calculateBMI(currentWeightKg, heightCm);
  const bmiStatus = bmi != null ? classifyAdultBMI(bmi) : null;
  const targetBmi = calculateBMI(targetWeightKg, heightCm);
  const targetBmiStatus = targetBmi != null ? classifyAdultBMI(targetBmi) : null;
  const normalRange = calculateNormalWeightRange(heightCm);
  const diffText = formatWeightDifference(currentWeightKg, targetWeightKg, unitWeight, lang);
  const fmt = (kg: number) => kgToDisplayWeight(kg, unitWeight).toFixed(1);
  const distanceToUpper = calculateWeightToNormalUpperBound(currentWeightKg, heightCm);
  const showDistanceToUpper = distanceToUpper != null && (bmiStatus === 'overweight' || bmiStatus === 'obesity');
  const hasValidAck = isUnderweightGoalAcknowledgementValid(latestAck, heightCm, currentWeightKg, targetWeightKg, targetBmi);
  const targetEvaluation = evaluateTargetWeightStatus({
    heightCm, currentWeightKg, targetWeightKg, hasValidAcknowledgement: hasValidAck,
  });
  const targetSummaryKey = pickTargetSummaryMessageKey(targetEvaluation.safetyStatus);

  const dateSet = new Set(dates);
  const periodEntries = weightEntriesAll.filter((w) => !w.excludedFromTrend && dateSet.has(w.date));
  const distinctDays = distinctDateCount(periodEntries, (w) => w.date);
  const readiness = evaluateTrendReadiness(distinctDays, dates.length);

  const byDate = new Map<string, number>();
  [...periodEntries].sort((a, b) => (a.date + a.time).localeCompare(b.date + b.time)).forEach((w) => byDate.set(w.date, w.weightKg));
  const perDatePoints = [...byDate.entries()].sort((a, b) => a[0].localeCompare(b[0]));
  const first = perDatePoints[0];
  const last = perDatePoints[perDatePoints.length - 1];
  const avgKg = perDatePoints.length > 0 ? perDatePoints.reduce((a, [, v]) => a + v, 0) / perDatePoints.length : null;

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

      {/* 目前狀態 */}
      <div className="section-title">{t('insights.body.currentStateTitle')}</div>
      <div className="card stack">
        <div className="row-between text-sm">
          <span className="text-muted">{t('onboarding.bodyData.height')}</span>
          <span className="font-bold">{heightCm != null ? `${heightCm.toFixed(0)} cm` : t('bmi.insufficientData')}</span>
        </div>
        <div className="row-between text-sm">
          <span className="text-muted">{t('onboarding.bodyData.currentWeight')}</span>
          <span className="font-bold">{currentWeightKg != null ? `${fmt(currentWeightKg)} ${unitWeight}` : t('bmi.insufficientData')}</span>
        </div>
        <div className="row-between text-sm">
          <span className="text-muted">{t('bmi.current.title')}</span>
          <span className="font-bold">{bmi != null ? bmi.toFixed(1) : t('bmi.insufficientData')}</span>
        </div>
        {bmiStatus && (
          <div className="row-between text-sm">
            <span className="text-muted">{t('bmi.current.statusLabel')}</span>
            <span className="font-bold">{t(`bmi.status.${bmiStatus}`)}</span>
          </div>
        )}
      </div>

      {/* 目標狀態 */}
      {targetWeightKg != null && (
        <>
          <div className="section-title">{t('insights.body.targetStateTitle')}</div>
          <div className="card stack">
            <div className="row-between text-sm">
              <span className="text-muted">{t('onboarding.target.weight')}</span>
              <span className="font-bold">{fmt(targetWeightKg)} {unitWeight}</span>
            </div>
            <div className="row-between text-sm">
              <span className="text-muted">{t('bmi.target.title')}</span>
              <span className="font-bold">{targetBmi != null ? targetBmi.toFixed(1) : t('bmi.insufficientData')}</span>
            </div>
            {targetBmiStatus && (
              <div className="row-between text-sm">
                <span className="text-muted">{t('bmi.target.statusLabel')}</span>
                <span className="font-bold">{t(`bmi.status.${targetBmiStatus}`)}</span>
              </div>
            )}
            {diffText && <div className="text-xs text-muted">{diffText}</div>}
          </div>
        </>
      )}

      {/* 一般正常體重參考範圍 */}
      {normalRange && (
        <div className="card stack">
          <div className="text-sm">{t('bmi.normalRange.text', { min: fmt(normalRange.minKg), max: fmt(normalRange.maxKg) })}</div>
          <div className="text-xs text-muted">{t('bmi.normalRange.note')}</div>
        </div>
      )}

      {/* 健康摘要卡:過重/肥胖時的上緣差值 + 目標 BMI 的中性摘要 */}
      {(showDistanceToUpper || targetSummaryKey) && (
        <div className="card stack">
          <div className="font-bold text-sm">{t('bmi.healthSummary.title')}</div>
          {showDistanceToUpper && <div className="text-sm">{t('bmi.distanceToNormal.text', { diff: fmt(distanceToUpper!) })}</div>}
          {targetSummaryKey && <div className="text-sm">{t(targetSummaryKey)}</div>}
        </div>
      )}

      {/* 體重趨勢:資料不足時只顯示文字,不畫假趨勢線 */}
      <div className="section-title">{t('insights.weightTrend')}</div>
      {!readiness.canShowSimpleDiff ? (
        <div className="text-sm text-muted">{t('insights.body.trendInsufficient')}</div>
      ) : readiness.canShowPreliminaryTrend ? (
        <div className="card stack">
          <TrendChart
            points={perDatePoints.map(([date, kg]) => ({ label: date.slice(5), value: kgToDisplayWeight(kg, unitWeight) }))}
            unit={unitWeight}
            summary={t('insights.weightTrend')}
          />
          {readiness.canShowSevenDayAverage && avgKg != null && (
            <div className="text-sm text-muted">{t('insights.body.sevenDayAverage', { avg: fmt(avgKg), unit: unitWeight })}</div>
          )}
        </div>
      ) : (
        <div className="card">
          <div className="text-sm">{t('insights.body.simpleDiff', { first: fmt(first[1]), last: fmt(last[1]), unit: unitWeight })}</div>
        </div>
      )}
    </InsightsLayout>
  );
}
