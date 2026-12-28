import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { AppScaffold, TopAppBar } from '../components/layout';
import { PrimaryButton, SecondaryButton } from '../components/buttons';
import { CatCompanionCard } from '../components/cards';
import { NoChallengeState } from '../components/NoChallengeState';
import { useI18n } from '../i18n';
import { useChallengeStore } from '../stores/challengeStore';
import { useTaskStore } from '../stores/taskStore';
import { useRecordStore } from '../stores/recordStore';
import { useUserStore } from '../stores/userStore';
import { useRecalc } from '../hooks/useRecalc';
import { generateDailyTasks } from '../services/taskService';
import { hasActiveRestriction } from '../services/challengeService';
import { todayStr } from '../services/dateUtil';
import { latestWeightKg } from '../services/unitUtil';
import { isRestrictedRecommendationMode } from '../utils/bmi';

type ReturnOption = 'continue' | 'extend' | 'restart' | 'newChallenge' | 'archive' | 'recordsOnly';
const OPTIONS: ReturnOption[] = ['continue', 'extend', 'restart', 'newChallenge', 'archive', 'recordsOnly'];

export default function ReturnPage() {
  const navigate = useNavigate();
  const { t } = useI18n();
  const challenge = useChallengeStore((s) => s.challenge);
  const resetConsecutiveUnrecorded = useChallengeStore((s) => s.resetConsecutiveUnrecorded);
  const markReturnHandled = useChallengeStore((s) => s.markReturnHandled);
  const heightCm = useUserStore((s) => s.heightCm);
  const weightEntries = useRecordStore((s) => s.weightEntries);
  const recalc = useRecalc();
  const [selected, setSelected] = useState<ReturnOption | null>(null);
  const [confirming, setConfirming] = useState(false);

  if (!challenge) return <AppScaffold><NoChallengeState /></AppScaffold>;

  const today = todayStr();

  const chooseOption = (opt: ReturnOption) => {
    if (opt !== 'continue') return; // 本原型版本僅完整支援「繼續原挑戰」
    setSelected(opt);
    setConfirming(true);
  };

  const confirmContinue = () => {
    // 回歸任務生成的安全模式:目前 BMI 過輕「或」既有限制(目標過輕、安全篩選高風險)任一觸發即生效
    const restrictedMode = isRestrictedRecommendationMode({
      heightCm, currentWeightKg: latestWeightKg(weightEntries), hasStoredRestriction: hasActiveRestriction(challenge.restrictionReasons),
    });
    const tasks = generateDailyTasks({
      date: today, dayType: 'return', goalType: challenge.goalType, safety: challenge.safety, restrictedMode,
    });
    useTaskStore.setState((s) => ({ dailyTasks: { ...s.dailyTasks, [today]: tasks } }));
    resetConsecutiveUnrecorded();
    markReturnHandled();
    useChallengeStore.setState((s) => ({ returnFlow: { ...s.returnFlow, pendingRewardDate: today } }));
    recalc(today);
    navigate('/home');
  };

  return (
    <AppScaffold>
      <TopAppBar title={t('return.welcome.title')} />
      <div className="stack">
        <CatCompanionCard message={t('return.welcome.body')} mood="wave" />

        <div className="card">
          <div className="font-bold" style={{ marginBottom: 6 }}>{t('return.summary.title')}</div>
          <div className="text-sm text-muted">{t('home.day', { day: challenge.currentDay })} / {challenge.durationDays}</div>
        </div>

        {confirming ? (
          <div className="card stack">
            <div className="font-bold">{t('return.confirm.title')}</div>
            <div className="text-sm text-muted">{t('return.options.continue')}</div>
            <div className="text-sm text-muted">{t('return.tasksTitle')}</div>
            <PrimaryButton onClick={confirmContinue}>{t('return.confirm.title')}</PrimaryButton>
            <SecondaryButton onClick={() => { setConfirming(false); setSelected(null); }}>{t('common.cancel')}</SecondaryButton>
          </div>
        ) : (
          <>
            <div className="section-title">{t('return.options.title')}</div>
            <div className="stack">
              {OPTIONS.map((opt) => (
                <SecondaryButton
                  key={opt}
                  onClick={() => chooseOption(opt)}
                  disabled={opt !== 'continue'}
                  style={selected === opt ? { outline: '2px solid var(--color-primary)' } : undefined}
                >
                  {t(`return.options.${opt}`)}
                </SecondaryButton>
              ))}
            </div>
          </>
        )}
      </div>
    </AppScaffold>
  );
}
