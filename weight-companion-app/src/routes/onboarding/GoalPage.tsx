import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { OnboardingLayout } from './OnboardingLayout';
import { PrimaryButton, SecondaryButton } from '../../components/buttons';
import { useI18n } from '../../i18n';
import { useUserStore } from '../../stores/userStore';
import type { ChallengeGoalType } from '../../types';

export default function GoalPage() {
  const navigate = useNavigate();
  const { t } = useI18n();
  const updateDraft = useUserStore((s) => s.updateDraft);
  const [goalType, setGoalType] = useState<ChallengeGoalType | null>(null);

  const options: { key: ChallengeGoalType; labelKey: string }[] = [
    { key: 'weight', labelKey: 'onboarding.goal.weight' },
    { key: 'habit', labelKey: 'onboarding.goal.habit' },
    { key: 'both', labelKey: 'onboarding.goal.both' },
  ];

  const next = () => {
    updateDraft({ goalType: goalType ?? 'habit' });
    navigate('/onboarding/body-data');
  };

  return (
    <OnboardingLayout step="goal" title={t('onboarding.goal.title')}>
      <div className="stack">
        {options.map((o) => (
          <SecondaryButton key={o.key} onClick={() => setGoalType(o.key)} style={goalType === o.key ? { outline: '2px solid var(--color-primary)' } : undefined}>
            {t(o.labelKey)}
          </SecondaryButton>
        ))}
      </div>
      <PrimaryButton onClick={next} disabled={!goalType}>{t('common.next')}</PrimaryButton>
    </OnboardingLayout>
  );
}
