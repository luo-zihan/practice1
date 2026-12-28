import { useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import { AppScaffold, TopAppBar } from '../components/layout';
import { PrimaryButton, SecondaryButton } from '../components/buttons';
import { NoChallengeState } from '../components/NoChallengeState';
import { useI18n } from '../i18n';
import { useChallengeStore } from '../stores/challengeStore';
import { useRewardStore } from '../stores/rewardStore';
import { useRecordStore } from '../stores/recordStore';
import { useTaskStore } from '../stores/taskStore';

const CHALLENGE_COMPLETE_REWARD = 100;
const PARTICIPATED = ['full', 'basic', 'participated'];

function weightGoalStatus(startKg?: number, targetKg?: number, latestKg?: number): 'notSet' | 'achieved' | 'partial' | 'notAchieved' {
  if (targetKg == null || startKg == null || latestKg == null) return 'notSet';
  const totalNeeded = Math.abs(targetKg - startKg);
  if (totalNeeded === 0) return 'achieved';
  const progressed = Math.abs(latestKg - startKg);
  const ratio = progressed / totalNeeded;
  if (ratio >= 0.9) return 'achieved';
  if (ratio >= 0.4) return 'partial';
  return 'notAchieved';
}

export default function ChallengeCompletePage() {
  const navigate = useNavigate();
  const { t } = useI18n();
  const challenge = useChallengeStore((s) => s.challenge);
  const archiveCurrentAndClear = useChallengeStore((s) => s.archiveCurrentAndClear);
  const pauseChallenge = useChallengeStore((s) => s.pauseChallenge);
  const grantEventOnce = useRewardStore((s) => s.grantEventOnce);
  const weightEntries = useRecordStore((s) => s.weightEntries);
  const dayStatusMap = useTaskStore((s) => s.dayStatus);

  useEffect(() => {
    if (!challenge) return;
    grantEventOnce(`challengeComplete:${challenge.id}`, CHALLENGE_COMPLETE_REWARD);
  }, [challenge, grantEventOnce]);

  if (!challenge) return <AppScaffold><NoChallengeState /></AppScaffold>;

  const sortedWeights = [...weightEntries].sort((a, b) => (a.date + a.time).localeCompare(b.date + b.time));
  const latestWeight = sortedWeights[sortedWeights.length - 1]?.weightKg;
  const goalStatus = weightGoalStatus(challenge.startWeightKg, challenge.targetWeightKg, latestWeight);

  const statuses = Object.values(dayStatusMap);
  const participatedCount = statuses.filter((s) => PARTICIPATED.includes(s)).length;

  const goNewChallenge = () => { archiveCurrentAndClear(); navigate('/onboarding/language'); };
  const goRecordsOnly = () => { archiveCurrentAndClear(); navigate('/home'); };
  const goPauseBreak = () => { pauseChallenge('indefinite'); navigate('/home'); };

  return (
    <AppScaffold>
      <TopAppBar title={t('challengeComplete.title')} />
      <div className="stack">
        <div className="card">
          <div className="font-bold">{t('challengeComplete.daysWalked', { days: challenge.currentDay })}</div>
        </div>

        <div className="card">
          <div className="row-between">
            <span className="text-sm text-muted">{t('challengeComplete.weightGoal.title')}</span>
            <span className="font-bold">{t(`challengeComplete.weightGoal.${goalStatus}`)}</span>
          </div>
        </div>

        <div className="card">
          <div className="row-between">
            <span className="text-sm text-muted">{t('challengeComplete.habitGoal.title')}</span>
            <span className="font-bold">{participatedCount} {t('common.today')}</span>
          </div>
        </div>

        <div className="section-title">{t('challengeComplete.nextOptions.title')}</div>
        <div className="stack">
          <PrimaryButton onClick={() => navigate('/report/final')}>{t('challengeComplete.nextOptions.viewReport')}</PrimaryButton>
          <SecondaryButton onClick={() => navigate('/home')}>{t('challengeComplete.nextOptions.maintain')}</SecondaryButton>
          <SecondaryButton onClick={goNewChallenge}>{t('challengeComplete.nextOptions.newChallenge')}</SecondaryButton>
          <SecondaryButton onClick={goPauseBreak}>{t('challengeComplete.nextOptions.pause')}</SecondaryButton>
          <SecondaryButton onClick={goRecordsOnly}>{t('challengeComplete.nextOptions.recordsOnly')}</SecondaryButton>
        </div>
      </div>
    </AppScaffold>
  );
}
