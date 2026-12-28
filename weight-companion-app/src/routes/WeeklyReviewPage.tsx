import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { AppScaffold, TopAppBar } from '../components/layout';
import { PrimaryButton, SecondaryButton } from '../components/buttons';
import { FormField, TextInput, SegmentedControl } from '../components/forms';
import { CatCompanionCard } from '../components/cards';
import { NoChallengeState } from '../components/NoChallengeState';
import { useI18n } from '../i18n';
import { useChallengeStore } from '../stores/challengeStore';
import { useTaskStore } from '../stores/taskStore';
import { useRewardStore } from '../stores/rewardStore';
import { useRecordStore } from '../stores/recordStore';
import { useUserStore } from '../stores/userStore';
import { generateDailyTasks } from '../services/taskService';
import { hasActiveRestriction } from '../services/challengeService';
import { findTemplate } from '../data/taskTemplates';
import { offsetDateStr } from '../services/dateUtil';
import { latestWeightKg } from '../services/unitUtil';
import { isRestrictedRecommendationMode } from '../utils/bmi';
import type { DailyStatus } from '../types';

const WEEKLY_REVIEW_REWARD = 35;
const PARTICIPATED: DailyStatus[] = ['full', 'basic', 'participated'];

export default function WeeklyReviewPage() {
  const navigate = useNavigate();
  const { t } = useI18n();
  const challenge = useChallengeStore((s) => s.challenge);
  const weeklyReviews = useChallengeStore((s) => s.weeklyReviews);
  const currentWeekKey = useChallengeStore((s) => s.currentWeekKey);
  const claimWeeklyReview = useChallengeStore((s) => s.claimWeeklyReview);
  const dayStatusMap = useTaskStore((s) => s.dayStatus);
  const grantEventOnce = useRewardStore((s) => s.grantEventOnce);
  const heightCm = useUserStore((s) => s.heightCm);
  const weightEntries = useRecordStore((s) => s.weightEntries);

  const [reflection, setReflection] = useState('');
  const [focusNext, setFocusNext] = useState('');
  const [difficulty, setDifficulty] = useState<'lower' | 'maintain' | 'higher'>('maintain');
  const [higherConfirmed, setHigherConfirmed] = useState(false);

  if (!challenge) return <AppScaffold><NoChallengeState /></AppScaffold>;

  const weekKey = currentWeekKey();
  const alreadyClaimed = weeklyReviews.some((w) => w.weekKey === weekKey);

  const last7 = Array.from({ length: 7 }, (_, i) => offsetDateStr(-6 + i));
  const statuses = last7.map((d) => dayStatusMap[d]).filter((s): s is DailyStatus => !!s);
  const participatedCount = statuses.filter((s) => PARTICIPATED.includes(s)).length;

  // 未來任務預覽的安全模式:目前 BMI 過輕「或」既有限制(目標過輕、安全篩選高風險)任一觸發即生效
  const restrictedMode = isRestrictedRecommendationMode({
    heightCm, currentWeightKg: latestWeightKg(weightEntries), hasStoredRestriction: hasActiveRestriction(challenge.restrictionReasons),
  });

  const preview = Array.from({ length: 7 }, (_, i) => {
    const date = offsetDateStr(i + 1);
    const tasks = generateDailyTasks({ date, dayType: 'normal', goalType: challenge.goalType, safety: challenge.safety, restrictedMode });
    return { date, tasks };
  });

  const save = () => {
    const ok = claimWeeklyReview(weekKey, reflection, focusNext, difficulty);
    if (!ok) return;
    grantEventOnce(`weeklyReview:${weekKey}`, WEEKLY_REVIEW_REWARD);
    navigate('/home');
  };

  if (alreadyClaimed) {
    const past = weeklyReviews.find((w) => w.weekKey === weekKey)!;
    return (
      <AppScaffold>
        <TopAppBar title={t('weeklyReview.title')} onBack={() => navigate('/home')} />
        <div className="stack">
          <div className="card"><p>{t('weeklyReview.alreadyClaimed')}</p></div>
          <CatCompanionCard message={t('weeklyReview.alreadyClaimed')} mood="cheer" />
          <div className="card stack">
            <div>
              <div className="text-xs text-muted">{t('weeklyReview.reflection.title')}</div>
              <div className="text-sm">{past.reflection || '—'}</div>
            </div>
            <div>
              <div className="text-xs text-muted">{t('weeklyReview.focusNext.title')}</div>
              <div className="text-sm">{past.focusNext || '—'}</div>
            </div>
            <div>
              <div className="text-xs text-muted">{t('weeklyReview.difficulty.title')}</div>
              <div className="text-sm">{t(`weeklyReview.difficulty.${past.difficultyChoice}`)}</div>
            </div>
          </div>
        </div>
      </AppScaffold>
    );
  }

  return (
    <AppScaffold>
      <TopAppBar title={t('weeklyReview.title')} onBack={() => navigate('/home')} />
      <div className="stack">
        <div className="section-title">{t('weeklyReview.facts.title')}</div>
        <div className="card text-sm">{participatedCount} / {last7.length}</div>

        <div className="section-title">{t('weeklyReview.catInsight.title')}</div>
        {statuses.length === 0 ? (
          <CatCompanionCard message={t('weeklyReview.catInsight.insufficient')} mood="thinking" />
        ) : (
          <CatCompanionCard message={`${participatedCount}/${last7.length}`} mood="thinking" />
        )}

        <FormField label={t('weeklyReview.reflection.title')}>
          <textarea
            className="form-control"
            placeholder={t('weeklyReview.reflection.placeholder')}
            value={reflection}
            onChange={(e) => setReflection(e.target.value)}
            rows={3}
          />
        </FormField>

        <FormField label={t('weeklyReview.focusNext.title')}>
          <TextInput value={focusNext} onChange={(e) => setFocusNext(e.target.value)} />
        </FormField>

        <FormField label={t('weeklyReview.difficulty.title')}>
          <SegmentedControl
            ariaLabel={t('weeklyReview.difficulty.title')}
            value={difficulty}
            onChange={(v) => { setDifficulty(v); setHigherConfirmed(false); }}
            options={[
              { value: 'lower', label: t('weeklyReview.difficulty.lower') },
              { value: 'maintain', label: t('weeklyReview.difficulty.maintain') },
              { value: 'higher', label: t('weeklyReview.difficulty.higher') },
            ]}
          />
        </FormField>
        {difficulty === 'higher' && !higherConfirmed && (
          <div className="safety-alert stack">
            <div className="text-sm">{t('weeklyReview.difficulty.higherConfirm')}</div>
            <SecondaryButton onClick={() => setHigherConfirmed(true)}>{t('common.confirm')}</SecondaryButton>
          </div>
        )}

        <div className="section-title">{t('weeklyReview.preview.title')}</div>
        <div className="stack">
          {preview.map((p) => (
            <div key={p.date} className="text-sm text-muted">
              {p.date}: {p.tasks.map((tk) => findTemplate(tk.taskCode)?.titleKey).filter(Boolean).map((k) => t(k as string)).join(' · ') || t('home.emptyMain')}
            </div>
          ))}
        </div>

        <PrimaryButton onClick={save} disabled={difficulty === 'higher' && !higherConfirmed}>{t('weeklyReview.save')}</PrimaryButton>
      </div>
    </AppScaffold>
  );
}
