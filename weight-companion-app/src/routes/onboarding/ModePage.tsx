import { useNavigate } from 'react-router-dom';
import { OnboardingLayout } from './OnboardingLayout';
import { SecondaryButton } from '../../components/buttons';
import { useI18n } from '../../i18n';
import { useUserStore } from '../../stores/userStore';
import type { SetupMode } from '../../types';

export default function ModePage() {
  const navigate = useNavigate();
  const { t } = useI18n();
  const updateDraft = useUserStore((s) => s.updateDraft);

  const choose = (mode: SetupMode) => {
    updateDraft({ setupMode: mode });
    navigate('/onboarding/goal');
  };

  return (
    <OnboardingLayout step="mode" title={t('onboarding.mode.title')}>
      <SecondaryButton onClick={() => choose('quick')} style={{ height: 'auto', padding: '16px 20px', flexDirection: 'column', alignItems: 'flex-start', textAlign: 'left' }}>
        <span className="font-bold">{t('onboarding.mode.quick.title')}</span>
        <span className="text-sm text-muted">{t('onboarding.mode.quick.desc')}</span>
      </SecondaryButton>
      <SecondaryButton onClick={() => choose('full')} style={{ height: 'auto', padding: '16px 20px', flexDirection: 'column', alignItems: 'flex-start', textAlign: 'left' }}>
        <span className="font-bold">{t('onboarding.mode.full.title')}</span>
        <span className="text-sm text-muted">{t('onboarding.mode.full.desc')}</span>
      </SecondaryButton>
    </OnboardingLayout>
  );
}
