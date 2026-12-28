import { useNavigate } from 'react-router-dom';
import { OnboardingLayout } from './OnboardingLayout';
import { PrimaryButton, SecondaryButton } from '../../components/buttons';
import { useI18n } from '../../i18n';
import { useSettingsStore } from '../../stores/settingsStore';
import type { Language } from '../../types';

export default function LanguagePage() {
  const navigate = useNavigate();
  const { t, lang } = useI18n();
  const setLanguage = useSettingsStore((s) => s.setLanguage);

  const choose = (l: Language) => {
    setLanguage(l);
    navigate('/onboarding/welcome');
  };

  return (
    <OnboardingLayout step="language" title={t('onboarding.language.title')} showBack={false}>
      <PrimaryButton onClick={() => choose('zh-TW')} style={lang === 'zh-TW' ? { outline: '2px solid var(--color-primary)' } : undefined}>
        {t('onboarding.language.zh')}
      </PrimaryButton>
      <SecondaryButton onClick={() => choose('zh-CN')} style={lang === 'zh-CN' ? { outline: '2px solid var(--color-primary)' } : undefined}>
        {t('onboarding.language.cn')}
      </SecondaryButton>
      <SecondaryButton onClick={() => choose('en')} style={lang === 'en' ? { outline: '2px solid var(--color-primary)' } : undefined}>
        {t('onboarding.language.en')}
      </SecondaryButton>
    </OnboardingLayout>
  );
}
