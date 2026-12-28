import { useNavigate } from 'react-router-dom';
import { OnboardingLayout } from './OnboardingLayout';
import { PrimaryButton } from '../../components/buttons';
import { CatImage } from '../../components/CatImage';
import { useI18n } from '../../i18n';

export default function WelcomePage() {
  const navigate = useNavigate();
  const { t } = useI18n();
  return (
    <OnboardingLayout step="welcome" title={t('onboarding.welcome.title')}>
      <div className="card" style={{ textAlign: 'center' }}>
        <div className="onboarding-cat-hero">
          <CatImage mood="wave" className="onboarding-cat-hero__img" alt={t('onboarding.welcome.catAlt')} />
        </div>
        <p>{t('onboarding.welcome.body')}</p>
      </div>
      <PrimaryButton onClick={() => navigate('/onboarding/age')}>{t('onboarding.welcome.start')}</PrimaryButton>
    </OnboardingLayout>
  );
}
