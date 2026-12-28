import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { OnboardingLayout } from './OnboardingLayout';
import { PrimaryButton, SecondaryButton } from '../../components/buttons';
import { useI18n } from '../../i18n';
import { useUserStore } from '../../stores/userStore';
import type { CatTone } from '../../types';

const TONES: CatTone[] = ['gentle', 'coach', 'energetic', 'quiet'];

export default function CatStylePage() {
  const navigate = useNavigate();
  const { t } = useI18n();
  const updateDraft = useUserStore((s) => s.updateDraft);
  const draftTone = useUserStore((s) => s.draft.catTone);
  const [catTone, setCatTone] = useState<CatTone | null>(draftTone ?? null);

  const next = () => {
    if (!catTone) return;
    updateDraft({ catTone });
    navigate('/onboarding/notifications');
  };

  return (
    <OnboardingLayout step="cat-style" title={t('onboarding.catTone.title')}>
      <div className="stack">
        {TONES.map((tone) => (
          <SecondaryButton
            key={tone}
            onClick={() => setCatTone(tone)}
            style={catTone === tone ? { outline: '2px solid var(--color-primary)' } : undefined}
          >
            {t(`onboarding.catTone.${tone}`)}
          </SecondaryButton>
        ))}
      </div>
      <PrimaryButton onClick={next} disabled={!catTone}>{t('common.next')}</PrimaryButton>
    </OnboardingLayout>
  );
}
