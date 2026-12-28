import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { OnboardingLayout } from './OnboardingLayout';
import { PrimaryButton, SecondaryButton } from '../../components/buttons';
import { FormField, TextInput } from '../../components/forms';
import { useI18n } from '../../i18n';
import { useUserStore } from '../../stores/userStore';

const DURATIONS = [30, 50, 90, 100, 180];

export default function DurationPage() {
  const navigate = useNavigate();
  const { t } = useI18n();
  const updateDraft = useUserStore((s) => s.updateDraft);
  const [sub, setSub] = useState<'duration' | 'time' | 'difficulty'>('duration');
  const [duration, setDuration] = useState<number | null>(null);
  const [custom, setCustom] = useState('');
  const [, setTime] = useState<'short' | 'medium' | 'long' | null>(null);

  if (sub === 'duration') {
    return (
      <OnboardingLayout step="duration" title={t('onboarding.duration.title')}>
        <div className="stack" style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 }}>
          {DURATIONS.map((d) => (
            <SecondaryButton key={d} onClick={() => { setDuration(d); setCustom(''); }} style={duration === d ? { outline: '2px solid var(--color-primary)' } : undefined}>
              {d}
            </SecondaryButton>
          ))}
        </div>
        <FormField label={t('onboarding.duration.custom')}>
          <TextInput type="number" min={21} max={365} inputMode="numeric" value={custom} onChange={(e) => { setCustom(e.target.value); setDuration(null); }} />
        </FormField>
        <PrimaryButton
          disabled={!duration && !(custom && Number(custom) >= 21 && Number(custom) <= 365)}
          onClick={() => setSub('time')}
        >
          {t('common.next')}
        </PrimaryButton>
      </OnboardingLayout>
    );
  }

  if (sub === 'time') {
    return (
      <OnboardingLayout step="duration" title={t('onboarding.time.title')}>
        <div className="stack">
          {(['short', 'medium', 'long'] as const).map((key) => (
            <SecondaryButton key={key} onClick={() => { setTime(key); setSub('difficulty'); }}>
              {t(`onboarding.time.${key}`)}
            </SecondaryButton>
          ))}
        </div>
      </OnboardingLayout>
    );
  }

  return (
    <OnboardingLayout step="duration" title={t('onboarding.difficulty.title')}>
      <p className="text-sm text-muted">{t('onboarding.difficulty.hint')}</p>
      <div className="stack">
        {(['gentle', 'normal', 'active'] as const).map((key) => (
          <SecondaryButton
            key={key}
            onClick={() => {
              const finalDuration = duration ?? Number(custom);
              updateDraft({ durationDays: finalDuration, difficulty: key });
              navigate('/onboarding/cat-style');
            }}
          >
            {t(`onboarding.difficulty.${key}`)}
          </SecondaryButton>
        ))}
      </div>
    </OnboardingLayout>
  );
}
