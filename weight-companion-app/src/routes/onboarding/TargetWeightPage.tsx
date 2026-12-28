import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { OnboardingLayout } from './OnboardingLayout';
import { PrimaryButton, SecondaryButton } from '../../components/buttons';
import { FormField, WeightField } from '../../components/forms';
import { UnderweightAckFlow } from '../../components/UnderweightAckFlow';
import { useI18n } from '../../i18n';
import { useUserStore } from '../../stores/userStore';
import { useSettingsStore } from '../../stores/settingsStore';
import { useSafetyStore } from '../../stores/safetyStore';
import { formatWeightDifference } from '../../services/unitUtil';
import {
  calculateBMI, evaluateTargetWeightStatus, isUnderweightSafetyStatus, isSeverelyUnderweightSafetyStatus,
  type TargetWeightEvaluation,
} from '../../utils/bmi';
import { isUnderweightGoalAcknowledgementValid } from '../../utils/underweightAcknowledgement';

function pickStatusMessageKey(evaluation: TargetWeightEvaluation): string | null {
  if (evaluation.direction === 'same') return 'target.status.same';
  if (evaluation.direction === 'gain' && !isUnderweightSafetyStatus(evaluation.safetyStatus)) return 'target.status.gain';
  if (evaluation.safetyStatus === 'safe_normal') return 'target.status.withinNormal';
  if (evaluation.safetyStatus === 'overweight_stage_goal' || evaluation.safetyStatus === 'obesity_stage_goal') return 'target.status.stageGoal';
  return null;
}

export default function TargetWeightPage() {
  const navigate = useNavigate();
  const { t, lang } = useI18n();
  const draft = useUserStore((s) => s.draft);
  const updateDraft = useUserStore((s) => s.updateDraft);
  const unitWeight = useSettingsStore((s) => s.unitWeight);
  const latestAck = useSafetyStore((s) => s.latestAcknowledgement());

  const heightCm = draft.heightCm;
  const currentWeightKg = draft.currentWeightKg;
  const [targetWeightKg, setTargetWeightKg] = useState<number | undefined>(draft.targetWeightKg);

  const targetBmiPreview = calculateBMI(targetWeightKg, heightCm);
  const hasValidAck = isUnderweightGoalAcknowledgementValid(latestAck, heightCm, currentWeightKg, targetWeightKg, targetBmiPreview);
  const evaluation = evaluateTargetWeightStatus({
    heightCm, currentWeightKg, targetWeightKg, hasValidAcknowledgement: hasValidAck,
  });
  const severity = isSeverelyUnderweightSafetyStatus(evaluation.safetyStatus) ? 'severely_underweight' as const : 'underweight' as const;
  const requiresAck = isUnderweightSafetyStatus(evaluation.safetyStatus) && !!targetWeightKg;
  const statusKey = pickStatusMessageKey(evaluation);
  const diffText = formatWeightDifference(currentWeightKg, targetWeightKg, unitWeight, lang);

  const proceed = () => {
    if (targetWeightKg) updateDraft({ targetWeightKg });
    navigate('/onboarding/duration');
  };

  const skip = () => navigate('/onboarding/duration');

  return (
    <OnboardingLayout step="target" title={t('onboarding.target.title')}>
      <p className="text-sm text-muted">{t('onboarding.target.body')}</p>
      {draft.goalType === 'habit' && <p className="text-xs text-muted">{t('onboarding.target.habitNotice')}</p>}

      {/* 1. 目標體重 */}
      <FormField label={`${t('onboarding.target.weight')} (${unitWeight})`}>
        <WeightField key={unitWeight} initialKg={targetWeightKg} unit={unitWeight} onChangeKg={setTargetWeightKg} />
      </FormField>

      {targetWeightKg != null && heightCm != null && (
        <>
          {/* 2. 預計 BMI 與預計體位 */}
          <div className="card stack">
            <div className="row-between">
              <span className="text-sm text-muted">{t('bmi.target.title')}</span>
              <span className="font-bold">{evaluation.targetBmi != null ? evaluation.targetBmi.toFixed(1) : t('bmi.insufficientData')}</span>
            </div>
            {evaluation.targetBmiStatus && (
              <div className="row-between text-sm">
                <span className="text-muted">{t('bmi.target.statusLabel')}</span>
                <span className="font-bold">{t(`bmi.status.${evaluation.targetBmiStatus}`)}</span>
              </div>
            )}
          </div>

          {/* 3. 與目前體重的差異 */}
          {diffText && (
            <div className="card">
              <div className="text-sm">{diffText}</div>
            </div>
          )}

          {/* 4. 目標狀態說明 + 下一步操作入口 */}
          <div className="card stack">
            {statusKey && <div className="text-sm">{t(statusKey, { diff: evaluation.weightDiffKg != null ? Math.abs(evaluation.weightDiffKg).toFixed(1) : '' })}</div>}
            <div className="text-xs text-muted">{t('bmi.target.disclaimer')}</div>
            <UnderweightAckFlow
              heightCm={heightCm}
              currentWeightKg={currentWeightKg}
              targetWeightKg={targetWeightKg}
              targetBmi={evaluation.targetBmi}
              requiresAck={requiresAck}
              hasValidAck={hasValidAck}
              severity={severity}
              unitWeight={unitWeight}
              onSaved={(kg) => updateDraft({ targetWeightKg: kg })}
            />
          </div>
        </>
      )}

      {/* 5. 下一步 */}
      <PrimaryButton onClick={proceed} disabled={requiresAck && !hasValidAck}>{t('common.next')}</PrimaryButton>
      <SecondaryButton onClick={skip}>{t('common.skip')}</SecondaryButton>
    </OnboardingLayout>
  );
}
