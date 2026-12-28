import { useNavigate } from 'react-router-dom';
import { OnboardingLayout } from './OnboardingLayout';
import { PrimaryButton, SecondaryButton } from '../../components/buttons';
import { useI18n } from '../../i18n';
import { useUserStore } from '../../stores/userStore';

export default function NotificationsPage() {
  const navigate = useNavigate();
  const { t } = useI18n();
  const updateDraft = useUserStore((s) => s.updateDraft);

  const choose = (optIn: boolean) => {
    updateDraft({ notificationsOptIn: optIn });
    navigate('/onboarding/summary');
  };

  return (
    <OnboardingLayout step="notifications" title={t('onboarding.notifications.title')}>
      <div className="card">
        <p>{t('onboarding.notifications.body')}</p>
      </div>
      <PrimaryButton onClick={() => choose(true)}>{t('onboarding.notifications.enable')}</PrimaryButton>
      <SecondaryButton onClick={() => choose(false)}>{t('onboarding.notifications.disable')}</SecondaryButton>
    </OnboardingLayout>
  );
}
