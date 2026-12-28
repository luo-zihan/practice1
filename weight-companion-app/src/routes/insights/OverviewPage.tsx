import { InsightsLayout } from './InsightsLayout';
import { MetricCard } from '../../components/cards';
import { SegmentedControl } from '../../components/forms';
import { EmptyState } from '../../components/feedback';
import { useI18n } from '../../i18n';
import { useChallengeStore } from '../../stores/challengeStore';
import { useTaskStore } from '../../stores/taskStore';
import { useInsightsPeriod } from '../../hooks/useInsightsPeriod';
import type { DailyStatus } from '../../types';

const PARTICIPATED: DailyStatus[] = ['full', 'basic', 'participated'];
const ACTIONED: DailyStatus[] = ['full', 'basic'];

export default function OverviewPage() {
  const { t } = useI18n();
  const challenge = useChallengeStore((s) => s.challenge);
  const dayStatusMap = useTaskStore((s) => s.dayStatus);
  const dailyTasks = useTaskStore((s) => s.dailyTasks);
  const { period, setPeriod, dates } = useInsightsPeriod(challenge?.startDate);

  const statuses = dates.map((d) => dayStatusMap[d]).filter((s): s is DailyStatus => !!s);
  const pct = (n: number, d: number) => (d > 0 ? Math.round((n / d) * 100) : 0);

  const effectiveCount = statuses.filter((s) => PARTICIPATED.includes(s)).length;
  const actionCount = statuses.filter((s) => ACTIONED.includes(s)).length;
  const restCount = statuses.filter((s) => s === 'rest').length;
  const recoveryCount = statuses.filter((s) => s === 'recovery').length;
  const dataFilledCount = statuses.length;

  let mainTotal = 0;
  let mainDone = 0;
  dates.forEach((d) => {
    const tasks = dailyTasks[d];
    if (!tasks) return;
    const main = tasks.filter((tk) => tk.role === 'main');
    mainTotal += main.length;
    mainDone += main.filter((tk) => tk.status === 'completed').length;
  });

  const fraction = (num: number, denom: number) => t('insights.value.daysFraction', { num, denom });
  const percentSub = (num: number, denom: number) => (denom > 0 ? t('insights.value.percentSuffix', { pct: pct(num, denom) }) : undefined);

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

      {statuses.length === 0 ? (
        <EmptyState icon="📊" title={t('insights.state.noData')} body={t('insights.state.insufficient')} />
      ) : (
        <div className="row wrap" style={{ gap: 10 }}>
          <MetricCard
            label={t('insights.effectiveParticipation')}
            value={fraction(effectiveCount, dates.length)}
            sub={percentSub(effectiveCount, dates.length)}
            info={t('insights.effectiveParticipation.desc')}
          />
          <MetricCard
            label={t('insights.actionParticipation')}
            value={fraction(actionCount, dates.length)}
            sub={percentSub(actionCount, dates.length)}
            info={t('insights.actionParticipation.desc')}
          />
          <MetricCard
            label={t('insights.mainCompletion')}
            value={mainTotal > 0 ? t('insights.value.itemsFraction', { num: mainDone, denom: mainTotal }) : t('insights.state.noData')}
            sub={mainTotal > 0 ? percentSub(mainDone, mainTotal) : undefined}
            info={t('insights.mainCompletion.desc')}
          />
          <MetricCard
            label={t('insights.restRecoveryRatio')}
            value={t('insights.value.restRecoveryCount', { rest: restCount, recovery: recoveryCount })}
          />
          <MetricCard
            label={t('insights.dataCompleteness')}
            value={fraction(dataFilledCount, dates.length)}
            sub={percentSub(dataFilledCount, dates.length)}
            info={t('insights.dataCompleteness.desc')}
          />
        </div>
      )}
    </InsightsLayout>
  );
}
