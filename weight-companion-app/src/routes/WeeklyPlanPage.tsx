import { useNavigate } from 'react-router-dom';
import { AppScaffold, TopAppBar } from '../components/layout';
import { SecondaryButton } from '../components/buttons';
import { NoChallengeState } from '../components/NoChallengeState';
import { useI18n } from '../i18n';
import { useChallengeStore } from '../stores/challengeStore';
import { useRecordStore } from '../stores/recordStore';
import { useUserStore } from '../stores/userStore';
import { generateDailyTasks } from '../services/taskService';
import { hasActiveRestriction } from '../services/challengeService';
import { findTemplate } from '../data/taskTemplates';
import { offsetDateStr } from '../services/dateUtil';
import { latestWeightKg } from '../services/unitUtil';
import { isRestrictedRecommendationMode } from '../utils/bmi';

export default function WeeklyPlanPage() {
  const navigate = useNavigate();
  const { t } = useI18n();
  const challenge = useChallengeStore((s) => s.challenge);
  const weeklyReviews = useChallengeStore((s) => s.weeklyReviews);
  const currentWeekKey = useChallengeStore((s) => s.currentWeekKey);
  const heightCm = useUserStore((s) => s.heightCm);
  const weightEntries = useRecordStore((s) => s.weightEntries);

  if (!challenge) return <AppScaffold><NoChallengeState /></AppScaffold>;

  const latestReview = weeklyReviews.find((w) => w.weekKey === currentWeekKey());

  // 未來任務預覽的安全模式:目前 BMI 過輕「或」既有限制(目標過輕、安全篩選高風險)任一觸發即生效
  const restrictedMode = isRestrictedRecommendationMode({
    heightCm, currentWeightKg: latestWeightKg(weightEntries), hasStoredRestriction: hasActiveRestriction(challenge.restrictionReasons),
  });

  const preview = Array.from({ length: 7 }, (_, i) => {
    const date = offsetDateStr(i + 1);
    const tasks = generateDailyTasks({ date, dayType: 'normal', goalType: challenge.goalType, safety: challenge.safety, restrictedMode });
    return { date, tasks };
  });

  return (
    <AppScaffold>
      <TopAppBar title={t('weeklyReview.preview.title')} onBack={() => navigate('/home')} />
      <div className="stack">
        <div className="card">
          <div className="row-between">
            <span className="text-sm text-muted">{t('onboarding.summary.difficultyLabel')}</span>
            <span className="font-bold">{t(`onboarding.difficulty.${challenge.difficulty}`)}</span>
          </div>
          {latestReview && (
            <div className="row-between">
              <span className="text-sm text-muted">{t('weeklyReview.focusNext.title')}</span>
              <span className="font-bold">{latestReview.focusNext || '—'}</span>
            </div>
          )}
        </div>

        <div className="section-title">{t('weeklyReview.preview.title')}</div>
        <div className="stack">
          {preview.map((p) => (
            <div key={p.date} className="text-sm text-muted">
              {p.date}: {p.tasks.map((tk) => findTemplate(tk.taskCode)?.titleKey).filter(Boolean).map((k) => t(k as string)).join(' · ') || t('home.emptyMain')}
            </div>
          ))}
        </div>

        <SecondaryButton onClick={() => navigate('/weekly-review')}>{t('weeklyReview.title')}</SecondaryButton>
      </div>
    </AppScaffold>
  );
}
