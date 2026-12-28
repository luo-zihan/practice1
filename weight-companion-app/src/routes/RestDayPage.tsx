import { useNavigate } from 'react-router-dom';
import { AppScaffold, TopAppBar } from '../components/layout';
import { PrimaryButton, SecondaryButton } from '../components/buttons';
import { EmptyState } from '../components/feedback';
import { NoChallengeState } from '../components/NoChallengeState';
import { useI18n } from '../i18n';
import { useChallengeStore } from '../stores/challengeStore';
import { useTaskStore } from '../stores/taskStore';
import { useSettingsStore } from '../stores/settingsStore';
import { useRoomStore } from '../stores/roomStore';
import { todayStr } from '../services/dateUtil';

export default function RestDayPage() {
  const navigate = useNavigate();
  const { t } = useI18n();
  const today = todayStr();
  const challenge = useChallengeStore((s) => s.challenge);
  const restCredits = useChallengeStore((s) => s.restCredits);
  const consumeRestCredit = useChallengeStore((s) => s.useRestCredit);
  const undoRestCredit = useChallengeStore((s) => s.undoRestCredit);
  const dayKindOverride = useTaskStore((s) => s.dayKindOverride[today]);
  const setDayKind = useTaskStore((s) => s.setDayKind);
  const clearDayKind = useTaskStore((s) => s.clearDayKind);
  const waterGoalMl = useSettingsStore((s) => s.waterGoalMl);
  const unlockAchievement = useRoomStore((s) => s.unlockAchievement);

  if (!challenge) return <AppScaffold><NoChallengeState /></AppScaffold>;

  const alreadyUsedToday = dayKindOverride === 'rest' && restCredits.usedDates.includes(today);
  const noCredits = restCredits.available <= 0 && !alreadyUsedToday;

  const confirm = () => {
    const ok = consumeRestCredit(today);
    if (!ok) return;
    setDayKind(today, 'rest', challenge.goalType, challenge.safety, waterGoalMl);
    unlockAchievement('first_rest_day');
    navigate('/home');
  };

  const undo = () => {
    clearDayKind(today, waterGoalMl);
    undoRestCredit(today);
    navigate('/home');
  };

  return (
    <AppScaffold>
      <TopAppBar title={t('restDay.title')} />
      <div className="stack">
        <div className="card">
          <p>{t('restDay.body')}</p>
          <p className="text-sm text-muted">{t('restDay.creditsLeft', { count: restCredits.available })}</p>
        </div>

        {alreadyUsedToday ? (
          <SecondaryButton onClick={undo}>{t('restDay.undo')}</SecondaryButton>
        ) : noCredits ? (
          <EmptyState title={t('restDay.noCreditsTitle')} body={t('restDay.noCreditsBody')} />
        ) : (
          <PrimaryButton onClick={confirm}>{t('restDay.confirm')}</PrimaryButton>
        )}
      </div>
    </AppScaffold>
  );
}
