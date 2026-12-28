import { useNavigate } from 'react-router-dom';
import { AppScaffold, TopAppBar } from '../components/layout';
import { TrendChart } from '../components/charts';
import { CatCompanionCard, MetricCard } from '../components/cards';
import { useI18n } from '../i18n';
import { useTaskStore } from '../stores/taskStore';
import { useRecordStore } from '../stores/recordStore';
import type { DailyStatus } from '../types';

const PARTICIPATED: DailyStatus[] = ['full', 'basic', 'participated'];
const ACTIONED: DailyStatus[] = ['full', 'basic'];

export default function FinalReportPage() {
  const navigate = useNavigate();
  const { t } = useI18n();
  const dayStatusMap = useTaskStore((s) => s.dayStatus);
  const dailyTasks = useTaskStore((s) => s.dailyTasks);
  const weightEntries = useRecordStore((s) => s.weightEntries);

  const statuses = Object.values(dayStatusMap);
  const total = statuses.length || 1;

  let mainDone = 0;
  let mainTotal = 0;
  Object.values(dailyTasks).forEach((tasks) => {
    const main = tasks.filter((tk) => tk.role === 'main');
    mainTotal += main.length;
    mainDone += main.filter((tk) => tk.status === 'completed').length;
  });

  // 一律使用依正式資料即時計算的統計,不再讀取 Prototype 測試工具寫入的固定假數字
  // (舊版曾經在載入「完成挑戰」測試模式時,把 effectiveParticipation 等寫成 165%/140% 這類不可能的數值)
  const stats = {
    effectiveParticipation: Math.round((statuses.filter((s) => PARTICIPATED.includes(s)).length / total) * 100),
    actionParticipation: Math.round((statuses.filter((s) => ACTIONED.includes(s)).length / total) * 100),
    rest: statuses.filter((s) => s === 'rest').length,
    recovery: statuses.filter((s) => s === 'recovery').length,
    unrecorded: statuses.filter((s) => s === 'unrecorded').length,
    mainCompletionRate: mainTotal > 0 ? mainDone / mainTotal : 0,
  };

  const sortedWeights = [...weightEntries]
    .filter((w) => !w.excludedFromTrend)
    .sort((a, b) => (a.date + a.time).localeCompare(b.date + b.time));
  const points = sortedWeights.map((w) => ({ label: w.date.slice(5), value: w.weightKg }));

  return (
    <AppScaffold>
      <TopAppBar title={t('finalReport.title')} onBack={() => navigate('/home')} />
      <div className="stack">
        <div className="row wrap" style={{ gap: 10 }}>
          <MetricCard label={t('finalReport.effectiveParticipation')} value={`${stats.effectiveParticipation}%`} />
          <MetricCard label={t('finalReport.actionParticipation')} value={`${stats.actionParticipation}%`} />
          <MetricCard label={t('finalReport.restRecovery')} value={`${stats.rest} / ${stats.recovery}`} />
          <MetricCard label={t('finalReport.mainCompletion')} value={`${Math.round(stats.mainCompletionRate * 100)}%`} />
        </div>

        <div className="section-title">{t('finalReport.habitOutcomes')}</div>
        <div className="text-sm text-muted">{stats.unrecorded} × {t('status.unrecorded')}</div>

        {points.length >= 2 && (
          <div className="card">
            <div className="font-bold" style={{ marginBottom: 8 }}>{t('finalReport.weightTrend')}</div>
            <TrendChart points={points} unit="kg" summary={t('finalReport.weightTrend')} />
          </div>
        )}

        <div className="section-title">{t('finalReport.catSummary')}</div>
        <CatCompanionCard message={t('finalReport.catSummaryText')} mood="cheer" />
      </div>
    </AppScaffold>
  );
}
