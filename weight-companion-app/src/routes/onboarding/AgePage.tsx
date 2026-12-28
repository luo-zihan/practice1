import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { OnboardingLayout } from './OnboardingLayout';
import { PrimaryButton, SecondaryButton } from '../../components/buttons';
import { useI18n } from '../../i18n';
import { useUserStore } from '../../stores/userStore';

export default function AgePage() {
  const navigate = useNavigate();
  const { t } = useI18n();
  const updateDraft = useUserStore((s) => s.updateDraft);
  const [blocked, setBlocked] = useState(false);

  if (blocked) {
    return (
      <OnboardingLayout step="age" title={t('onboarding.age.title')}>
        <div className="card">
          <p>{t('onboarding.age.blocked')}</p>
        </div>
        <SecondaryButton onClick={() => setBlocked(false)}>{t('common.back')}</SecondaryButton>
      </OnboardingLayout>
    );
  }

  return (
    <OnboardingLayout step="age" title={t('onboarding.age.title')}>
      <div className="card">
        <p>{t('onboarding.age.body')}</p>
      </div>
      <PrimaryButton onClick={() => { updateDraft({ ageConfirmed: true }); navigate('/onboarding/safety'); }}>
        {t('onboarding.age.confirm')}
      </PrimaryButton>
      <SecondaryButton onClick={() => setBlocked(true)}>{t('onboarding.age.deny')}</SecondaryButton>
    </OnboardingLayout>
  );
}
