import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { OnboardingLayout } from './OnboardingLayout';
import { PrimaryButton } from '../../components/buttons';
import { useI18n } from '../../i18n';
import { useUserStore } from '../../stores/userStore';
import { isHighRisk } from '../../services/challengeService';
import type { SafetyScreening } from '../../types';

const EMPTY: SafetyScreening = {
  exerciseLimit: false, fluidLimit: false, eatingConcern: false, pregnancyOrNursing: false,
  professionalGuidance: false, unsure: false, preferNotToSay: false,
};

const CHECK_KEYS: (keyof SafetyScreening)[] = ['exerciseLimit', 'fluidLimit', 'eatingConcern', 'pregnancyOrNursing', 'professionalGuidance', 'unsure', 'preferNotToSay'];

export default function SafetyPage() {
  const navigate = useNavigate();
  const { t } = useI18n();
  const updateDraft = useUserStore((s) => s.updateDraft);
  const [sub, setSub] = useState<'disclaimer' | 'screen'>('disclaimer');
  const [safety, setSafety] = useState<SafetyScreening>(EMPTY);

  if (sub === 'disclaimer') {
    return (
      <OnboardingLayout step="safety" title={t('onboarding.safetyDisclaimer.title')}>
        <div className="card">
          <p>{t('onboarding.safetyDisclaimer.body')}</p>
        </div>
        <PrimaryButton onClick={() => setSub('screen')}>{t('common.next')}</PrimaryButton>
      </OnboardingLayout>
    );
  }

  const toggle = (key: keyof SafetyScreening) => setSafety((s) => ({ ...s, [key]: !s[key] }));
  const highRisk = isHighRisk(safety);

  return (
    <OnboardingLayout step="safety" title={t('onboarding.safetyScreen.title')}>
      <p className="text-sm text-muted">{t('onboarding.safetyScreen.body')}</p>
      <div className="stack">
        {CHECK_KEYS.map((key) => (
          <label key={key} className="row card" style={{ cursor: 'pointer' }}>
            <input type="checkbox" checked={safety[key]} onChange={() => toggle(key)} style={{ width: 20, height: 20 }} />
            <span>{t(`onboarding.safety.${key}`)}</span>
          </label>
        ))}
      </div>
      {highRisk && (
        <div className="safety-alert">
          <div className="text-sm">{t('onboarding.safety.restrictedNotice')}</div>
        </div>
      )}
      <PrimaryButton onClick={() => { updateDraft({ safety }); navigate('/onboarding/mode'); }}>{t('common.next')}</PrimaryButton>
    </OnboardingLayout>
  );
}
