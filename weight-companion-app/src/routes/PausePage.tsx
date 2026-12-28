import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { AppScaffold, TopAppBar } from '../components/layout';
import { PrimaryButton, SecondaryButton } from '../components/buttons';
import { FormField, TextInput, SegmentedControl } from '../components/forms';
import { NoChallengeState } from '../components/NoChallengeState';
import { useI18n } from '../i18n';
import { useChallengeStore } from '../stores/challengeStore';

export default function PausePage() {
  const navigate = useNavigate();
  const { t } = useI18n();
  const challenge = useChallengeStore((s) => s.challenge);
  const pauseChallenge = useChallengeStore((s) => s.pauseChallenge);
  const resumeChallenge = useChallengeStore((s) => s.resumeChallenge);
  const [mode, setMode] = useState<'indefinite' | 'untilDate'>('indefinite');
  const [untilDate, setUntilDate] = useState('');

  if (!challenge) return <AppScaffold><NoChallengeState /></AppScaffold>;

  const confirmPause = () => {
    pauseChallenge(mode, mode === 'untilDate' ? untilDate : undefined);
    navigate('/home');
  };

  const confirmResume = () => {
    resumeChallenge();
    navigate('/home');
  };

  if (challenge.status === 'paused') {
    return (
      <AppScaffold>
        <TopAppBar title={t('pause.title')} />
        <div className="stack">
          <div className="card">
            <p>{t('pause.body')}</p>
          </div>
          <PrimaryButton onClick={confirmResume}>{t('pause.resume')}</PrimaryButton>
        </div>
      </AppScaffold>
    );
  }

  return (
    <AppScaffold>
      <TopAppBar title={t('pause.title')} />
      <div className="stack">
        <div className="card">
          <p>{t('pause.body')}</p>
        </div>
        <SegmentedControl
          ariaLabel={t('pause.title')}
          value={mode}
          onChange={setMode}
          options={[
            { value: 'indefinite', label: t('pause.indefinite') },
            { value: 'untilDate', label: t('pause.untilDate') },
          ]}
        />
        {mode === 'untilDate' && (
          <FormField label={t('pause.untilDate')}>
            <TextInput type="date" value={untilDate} onChange={(e) => setUntilDate(e.target.value)} />
          </FormField>
        )}
        <PrimaryButton onClick={confirmPause} disabled={mode === 'untilDate' && !untilDate}>{t('pause.confirm')}</PrimaryButton>
        <SecondaryButton onClick={() => navigate('/home')}>{t('common.cancel')}</SecondaryButton>
      </div>
    </AppScaffold>
  );
}
