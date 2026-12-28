import type { ReactNode } from 'react';
import { useNavigate } from 'react-router-dom';
import { InsightsLayout } from './InsightsLayout';
import { CatCompanionCard } from '../../components/cards';
import { useI18n } from '../../i18n';
import { useChallengeStore } from '../../stores/challengeStore';
import { useTaskStore } from '../../stores/taskStore';
import { useRecordStore } from '../../stores/recordStore';
import { useSettingsStore } from '../../stores/settingsStore';
import { offsetDateStr } from '../../services/dateUtil';
import { weeklyReportState, finalReportState, formatWeekRange } from '../../services/reportsService';
import {
  computeActivityStats, computeFoodStats, computeWaterStats, computeWeightRecordDays,
} from '../../utils/insightsStats';
import { averageMainDurationMinutes, daysWithMainSleep } from '../../utils/sleepStats';
import { splitDurationLabel } from '../../utils/sleepInput';
import type { DailyStatus } from '../../types';

const PARTICIPATED_STATUSES: DailyStatus[] = ['full', 'basic', 'participated'];
const CAT_TONES = ['gentle', 'coach', 'energetic', 'quiet'] as const;

function SummaryRow({ label, value }: { label: string; value: string }) {
  return (
    <div className="row-between text-sm">
      <span className="text-muted">{label}</span>
      <span className="font-bold">{value}</span>
    </div>
  );
}

/**
 * 正式週報摘要:固定用「目前這 7 天」(含今天)的正式資料彙整,和分析頁其他地方共用同一套
 * 統計純函式,不另外重算或建立第二套資料來源。無資料的項目一律顯示「本週尚無此類紀錄」,
 * 不硬湊數字。黑貓回顧依目前的貓咪語氣設定切換用字,內容只反映天數事實,不做評價。
 */
function WeeklySummaryCard() {
  const { t } = useI18n();
  const catTone = useSettingsStore((s) => s.catTone);
  const dayStatusMap = useTaskStore((s) => s.dayStatus);
  const dailyTasks = useTaskStore((s) => s.dailyTasks);
  const waterEntriesAll = useRecordStore((s) => s.waterEntries);
  const foodEntriesAll = useRecordStore((s) => s.foodEntries);
  const exerciseEntriesAll = useRecordStore((s) => s.exerciseEntries);
  const sleepEntriesAll = useRecordStore((s) => s.sleepEntries);
  const weightEntriesAll = useRecordStore((s) => s.weightEntries);

  const dates = Array.from({ length: 7 }, (_, i) => offsetDateStr(-6 + i));
  const dateSet = new Set(dates);

  const statuses = dates.map((d) => dayStatusMap[d]).filter((s): s is DailyStatus => !!s);
  const participatedDays = statuses.filter((s) => PARTICIPATED_STATUSES.includes(s)).length;

  let mainDone = 0;
  let mainTotal = 0;
  dates.forEach((d) => {
    const tasks = dailyTasks[d];
    if (!tasks) return;
    const main = tasks.filter((tk) => tk.role === 'main');
    mainTotal += main.length;
    mainDone += main.filter((tk) => tk.status === 'completed').length;
  });

  const waterStats = computeWaterStats(waterEntriesAll.filter((w) => dateSet.has(w.date)));
  const foodStats = computeFoodStats(foodEntriesAll.filter((f) => dateSet.has(f.date)));
  const activityStats = computeActivityStats(exerciseEntriesAll.filter((e) => dateSet.has(e.date)));
  const weekSleepEntries = sleepEntriesAll.filter((sl) => dateSet.has(sl.date));
  const sleepAvgMinutes = averageMainDurationMinutes(weekSleepEntries);
  const sleepDays = daysWithMainSleep(weekSleepEntries);
  const weightDays = computeWeightRecordDays(weightEntriesAll.filter((w) => dateSet.has(w.date)));

  const empty = t('insights.reports.weeklySummary.empty');
  const catBlurbKey = CAT_TONES.includes(catTone) ? `insights.reports.catBlurb.${catTone}` : 'insights.reports.catBlurb.gentle';

  return (
    <div className="card stack">
      <div className="font-bold text-sm">{t('insights.reports.weeklySummary.title')}</div>
      <div className="text-xs text-muted">{t('insights.reports.weeklySummary.range', { from: dates[0], to: dates[dates.length - 1] })}</div>

      <SummaryRow label={t('insights.reports.weeklySummary.participatedDays')} value={`${participatedDays}/${dates.length}`} />
      <SummaryRow
        label={t('insights.reports.weeklySummary.mainCompleted')}
        value={mainTotal > 0 ? `${mainDone}/${mainTotal}` : empty}
      />

      <div className="text-xs text-muted" style={{ marginTop: 4 }}>{t('insights.reports.weeklySummary.water')}</div>
      <div className="text-sm">
        {waterStats.daysWithRecord > 0
          ? t('insights.reports.weeklySummary.waterValue', { avg: waterStats.avgMlPerDay ?? 0, days: waterStats.daysWithRecord })
          : empty}
      </div>

      <div className="text-xs text-muted" style={{ marginTop: 4 }}>{t('insights.reports.weeklySummary.food')}</div>
      <div className="text-sm">
        {foodStats.daysWithRecord > 0
          ? t('insights.reports.weeklySummary.foodValue', { avg: foodStats.avgMainMealsPerDay ?? 0, days: foodStats.daysWithRecord })
          : empty}
      </div>

      <div className="text-xs text-muted" style={{ marginTop: 4 }}>{t('insights.reports.weeklySummary.activity')}</div>
      <div className="text-sm">
        {activityStats.daysWithRecord > 0
          ? t('insights.reports.weeklySummary.activityValue', { total: activityStats.totalMinutes, days: activityStats.daysWithRecord })
          : empty}
      </div>

      <div className="text-xs text-muted" style={{ marginTop: 4 }}>{t('insights.reports.weeklySummary.sleep')}</div>
      <div className="text-sm">
        {sleepAvgMinutes != null
          ? t('insights.reports.weeklySummary.sleepValue', { ...splitDurationLabel(sleepAvgMinutes), days: sleepDays })
          : empty}
      </div>

      <div className="text-xs text-muted" style={{ marginTop: 4 }}>{t('insights.reports.weeklySummary.weight')}</div>
      <div className="text-sm">
        {weightDays > 0 ? t('insights.reports.weeklySummary.weightValue', { days: weightDays }) : empty}
      </div>

      <div className="section-title" style={{ marginTop: 8 }}>{t('insights.reports.weeklySummary.catTitle')}</div>
      <CatCompanionCard message={t(catBlurbKey, { days: participatedDays, total: dates.length })} mood="idle" />
    </div>
  );
}

function ReportRow({
  title, subtitle, statusLabel, reason, onClick,
}: { title: string; subtitle: string; statusLabel: string; reason?: string; onClick?: () => void }) {
  const body: ReactNode = (
    <>
      <div>
        <div className="font-bold text-sm">{title}</div>
        <div className="text-xs text-muted">{subtitle}</div>
        {reason && <div className="text-xs text-muted" style={{ marginTop: 2 }}>{reason}</div>}
      </div>
      <span className="text-xs text-muted" style={{ flexShrink: 0, marginLeft: 8 }}>{statusLabel}</span>
    </>
  );
  if (onClick) {
    return (
      <button type="button" className="row-between card" style={{ width: '100%', textAlign: 'left', alignItems: 'flex-start' }} onClick={onClick}>
        {body}
      </button>
    );
  }
  return (
    <div className="row-between card" style={{ alignItems: 'flex-start', opacity: 0.7 }} aria-disabled="true">
      {body}
    </div>
  );
}

export default function ReportsPage() {
  const navigate = useNavigate();
  const { t } = useI18n();
  const challenge = useChallengeStore((s) => s.challenge);
  const weeklyReviews = useChallengeStore((s) => s.weeklyReviews);

  // 一律讀正規化過的 challenge.startDate(本地日期,YYYY-MM-DD),不再各自從 createdAt 推導
  const weekRange = (weekNum: number) => formatWeekRange(challenge?.startDate, weekNum);

  const week1State = weeklyReportState(1, challenge, weeklyReviews);
  const week2State = weeklyReportState(2, challenge, weeklyReviews);
  const finalState = finalReportState(challenge);
  const launchStage = challenge?.stages.find((s) => s.key === 'launch');

  const statusLabel = (state: 'completed' | 'pending' | 'missed' | 'notReached') => ({
    completed: t('insights.reports.status.completed'),
    pending: t('insights.reports.status.pending'),
    missed: t('insights.reports.status.missed'),
    notReached: t('insights.reports.status.notReached'),
  })[state];

  const weekReasonFor = (state: 'completed' | 'pending' | 'missed' | 'notReached') => {
    if (state === 'missed') return t('insights.reports.reason.missed');
    if (state === 'notReached') return t('insights.reports.reason.notReached');
    return undefined;
  };

  return (
    <InsightsLayout>
      <div className="stack">
        <WeeklySummaryCard />

        <ReportRow
          title={t('insights.reports.weekTitle', { week: 1 })}
          subtitle={weekRange(1)}
          statusLabel={statusLabel(week1State)}
          reason={weekReasonFor(week1State)}
          onClick={
            week1State === 'completed' ? () => navigate('/insights/reports/week/W1')
              : week1State === 'pending' ? () => navigate('/weekly-review')
                : undefined
          }
        />

        <ReportRow
          title={t('insights.reports.weekTitle', { week: 2 })}
          subtitle={weekRange(2)}
          statusLabel={statusLabel(week2State)}
          reason={weekReasonFor(week2State)}
          onClick={
            week2State === 'completed' ? () => navigate('/insights/reports/week/W2')
              : week2State === 'pending' ? () => navigate('/weekly-review')
                : undefined
          }
        />

        <ReportRow
          title={t('insights.reports.launchReport.title')}
          subtitle={launchStage ? t('stageComplete.daysWalked', { days: launchStage.days }) : t('stage.launch')}
          statusLabel={t('insights.reports.status.notGenerated')}
          reason={t('insights.reports.reason.notGenerated')}
        />

        <ReportRow
          title={t('insights.reports.midpointReport.title')}
          subtitle={challenge ? t('stageComplete.daysWalked', { days: Math.round(challenge.durationDays / 2) }) : ''}
          statusLabel={t('insights.reports.status.notReached')}
          reason={t('insights.reports.reason.notReached')}
        />

        <ReportRow
          title={t('finalReport.title')}
          subtitle={challenge ? t('stageComplete.daysWalked', { days: challenge.durationDays }) : ''}
          statusLabel={finalState === 'completed' ? t('insights.reports.status.completed') : t('insights.reports.status.notReached')}
          reason={finalState === 'notReached' ? t('insights.reports.reason.notReached') : undefined}
          onClick={finalState === 'completed' ? () => navigate('/report/final') : undefined}
        />
      </div>
    </InsightsLayout>
  );
}
