import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { OnboardingLayout } from './OnboardingLayout';
import { PrimaryButton, SecondaryButton } from '../../components/buttons';
import { FormField, HeightField, WeightField, SegmentedControl } from '../../components/forms';
import { ConfirmDialog } from '../../components/feedback';
import { useI18n } from '../../i18n';
import { useUserStore } from '../../stores/userStore';
import { useSettingsStore } from '../../stores/settingsStore';
import {
  isHeightPlausible, isWeightPlausible, kgToDisplayWeight,
} from '../../services/unitUtil';
import {
  calculateBMI, calculateNormalWeightRange, calculateWeightToNormalUpperBound, classifyAdultBMI,
} from '../../utils/bmi';

/** Onboarding Step A｜你的目前狀態:身高、目前體重、目前 BMI 與體位、正常體重參考範圍、(過重/肥胖時)距上緣差值 */
export default function BodyDataPage() {
  const navigate = useNavigate();
  const { t } = useI18n();
  const draft = useUserStore((s) => s.draft);
  const updateDraft = useUserStore((s) => s.updateDraft);
  const unitWeight = useSettingsStore((s) => s.unitWeight);
  const setUnitWeight = useSettingsStore((s) => s.setUnitWeight);

  const [heightCm, setHeightCm] = useState<number | undefined>(draft.heightCm);
  const [weightKg, setWeightKg] = useState<number | undefined>(draft.currentWeightKg);
  const [confirmOutOfRange, setConfirmOutOfRange] = useState(false);

  const bmi = calculateBMI(weightKg, heightCm);
  const status = bmi != null ? classifyAdultBMI(bmi) : null;
  const normalRange = calculateNormalWeightRange(heightCm);
  const distanceToUpper = calculateWeightToNormalUpperBound(weightKg, heightCm);
  const fmt = (kg: number) => kgToDisplayWeight(kg, unitWeight).toFixed(1);

  const outOfRange = (heightCm != null && !isHeightPlausible(heightCm)) || (weightKg != null && !isWeightPlausible(weightKg));
  const hasAnyInput = heightCm != null || weightKg != null;

  const proceed = () => {
    updateDraft({ heightCm, currentWeightKg: weightKg });
    navigate('/onboarding/target-weight');
  };

  const next = () => {
    if (hasAnyInput && outOfRange) {
      setConfirmOutOfRange(true);
      return;
    }
    proceed();
  };

  return (
    <OnboardingLayout step="current-state" title={t('onboarding.currentState.title')}>
      <p className="text-sm text-muted">{t('onboarding.bodyData.body')}</p>

      <FormField label={t('me.unit')}>
        <SegmentedControl
          ariaLabel={t('me.unit')}
          value={unitWeight}
          onChange={setUnitWeight}
          options={[{ value: 'kg', label: 'kg / cm' }, { value: 'lb', label: 'lb / ft-in' }]}
        />
      </FormField>

      <FormField label={t('onboarding.bodyData.height')}>
        <HeightField key={unitWeight} initialCm={heightCm} unit={unitWeight} onChangeCm={setHeightCm} />
      </FormField>

      <FormField label={`${t('onboarding.bodyData.currentWeight')} (${unitWeight})`}>
        <WeightField key={unitWeight} initialKg={weightKg} unit={unitWeight} onChangeKg={setWeightKg} />
      </FormField>

      {/* A. 主要 BMI 資訊:數值與體位分類是主要視覺焦點 */}
      <div className="card stack">
        <div className="text-xs text-muted">{t('bmi.current.title')}</div>
        <div className="bmi-hero-row">
          <span className="bmi-hero-value">{bmi != null ? bmi.toFixed(1) : t('bmi.insufficientData')}</span>
          {status && <span className="bmi-hero-status">{t(`bmi.status.${status}`)}</span>}
        </div>
        {bmi != null && heightCm != null && weightKg != null ? (
          <div className="text-xs text-muted">{t('bmi.current.usedValues', { height: heightCm.toFixed(0), weight: weightKg.toFixed(1) })}</div>
        ) : (
          <div className="text-xs text-muted">{t('bmi.current.insufficientData')}</div>
        )}
      </div>

      {/* B. 一般參考:正常體重範圍、(過重/肥胖時)距上緣差值 */}
      {normalRange && (
        <div className="card stack">
          <div className="text-sm">{t('bmi.normalRange.text', { min: fmt(normalRange.minKg), max: fmt(normalRange.maxKg) })}</div>
          <div className="text-xs text-muted">{t('bmi.normalRange.note')}</div>
          {distanceToUpper != null && (status === 'overweight' || status === 'obesity') && (
            <div className="text-sm" style={{ marginTop: 4 }}>{t('bmi.distanceToNormal.text', { diff: fmt(distanceToUpper) })}</div>
          )}
        </div>
      )}

      {/* C. 限制說明 */}
      {bmi != null && (
        <div className="text-xs text-muted" style={{ padding: '0 4px' }}>{t('bmi.current.disclaimer')}</div>
      )}

      <PrimaryButton onClick={next}>{t('common.next')}</PrimaryButton>
      <SecondaryButton onClick={proceed}>{t('common.skip')}</SecondaryButton>

      <ConfirmDialog
        open={confirmOutOfRange}
        title={t('onboarding.bodyData.outOfRangeTitle')}
        body={t('onboarding.bodyData.outOfRangeBody')}
        confirmLabel={t('onboarding.bodyData.outOfRangeConfirm')}
        cancelLabel={t('common.edit')}
        onConfirm={() => { setConfirmOutOfRange(false); proceed(); }}
        onCancel={() => setConfirmOutOfRange(false)}
      />
    </OnboardingLayout>
  );
}
