import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { AppScaffold, TopAppBar } from '../components/layout';
import { PrimaryButton, SecondaryButton } from '../components/buttons';
import { CatCompanionCard } from '../components/cards';
import { NoChallengeState } from '../components/NoChallengeState';
import { useI18n } from '../i18n';
import { useChallengeStore } from '../stores/challengeStore';
import { useTaskStore } from '../stores/taskStore';
import { useSettingsStore } from '../stores/settingsStore';
import { useRecordStore } from '../stores/recordStore';
import { todayStr } from '../services/dateUtil';
import type { RecoveryDayEntry } from '../types';

const REASONS: RecoveryDayEntry['reason'][] = ['unwell', 'lowEnergy', 'cyclePain', 'sleepLack', 'other', 'unspecified'];

export default function RecoveryDayPage() {
  const navigate = useNavigate();
  const { t } = useI18n();
  const today = todayStr();
  const challenge = useChallengeStore((s) => s.challenge);
  const dayKindOverride = useTaskStore((s) => s.dayKindOverride[today]);
  const setDayKind = useTaskStore((s) => s.setDayKind);
  const waterGoalMl = useSettingsStore((s) => s.waterGoalMl);
  const addRecoveryDay = useRecordStore((s) => s.addRecoveryDay);
  const [reason, setReason] = useState<RecoveryDayEntry['reason']>('unspecified');

  if (!challenge) return <AppScaffold><NoChallengeState /></AppScaffold>;

  const isActive = dayKindOverride === 'recovery';

  const confirm = () => {
    setDayKind(today, 'recovery', challenge.goalType, challenge.safety, waterGoalMl);
    addRecoveryDay({ date: today, reason });
    navigate('/home');
  };

  return (
    <AppScaffold>
      <TopAppBar title={t('recoveryDay.title')} />
      <div className="stack">
        <div className="card">
          <p>{t('recoveryDay.body')}</p>
        </div>

        {isActive ? (
          <CatCompanionCard message={t('recoveryDay.body')} />
        ) : (
          <>
            <div className="text-sm text-muted">{t('recoveryDay.reasonTitle')}</div>
            <div className="row wrap">
              {REASONS.map((r) => (
                <SecondaryButton
                  key={r}
                  onClick={() => setReason(r)}
                  style={reason === r ? { outline: '2px solid var(--color-primary)', width: 'auto' } : { width: 'auto' }}
                >
                  {t(`recoveryDay.reason.${r}`)}
                </SecondaryButton>
              ))}
            </div>
            <PrimaryButton onClick={confirm}>{t('recoveryDay.confirm')}</PrimaryButton>
          </>
        )}
      </div>
    </AppScaffold>
  );
}
