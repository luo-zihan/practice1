import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { AppScaffold, TopAppBar } from '../../components/layout';
import { PrimaryButton } from '../../components/buttons';
import { FormField, WeightField } from '../../components/forms';
import { UnderweightAckFlow } from '../../components/UnderweightAckFlow';
import { NoChallengeState } from '../../components/NoChallengeState';
import { useI18n } from '../../i18n';
import { useChallengeStore } from '../../stores/challengeStore';
import { useUserStore } from '../../stores/userStore';
import { useRecordStore } from '../../stores/recordStore';
import { useSettingsStore } from '../../stores/settingsStore';
import { useSafetyStore } from '../../stores/safetyStore';
import { formatWeightDifference, kgToDisplayWeight, latestWeightKg } from '../../services/unitUtil';
import {
  calculateBMI, classifyAdultBMI, evaluateTargetWeightStatus, isUnderweightSafetyStatus, isSeverelyUnderweightSafetyStatus,
} from '../../utils/bmi';
import { isUnderweightGoalAcknowledgementValid } from '../../utils/underweightAcknowledgement';
import { withUnderweightTargetReason } from '../../services/challengeService';

/**
 * 挑戰開始後修改目標體重的最小可用版本。只透過 updateChallenge() 局部 patch
 * targetWeightKg／restrictionReasons 兩個欄位,不呼叫任何 store 的 resetAll,
 * 因此不會動到挑戰天數、任務歷史、星願幣、房間或紀錄。
 */
export default function EditTargetWeightPage() {
  const navigate = useNavigate();
  const { t, lang } = useI18n();
  const challenge = useChallengeStore((s) => s.challenge);
  const updateChallenge = useChallengeStore((s) => s.updateChallenge);
  const heightCm = useUserStore((s) => s.heightCm);
  const weightEntries = useRecordStore((s) => s.weightEntries);
  const unitWeight = useSettingsStore((s) => s.unitWeight);
  const latestAck = useSafetyStore((s) => s.latestAcknowledgement());
  const currentWeightKg = latestWeightKg(weightEntries);

  const [targetWeightKg, setTargetWeightKg] = useState<number | undefined>(challenge?.targetWeightKg);
  const [savedNotice, setSavedNotice] = useState(false);

  if (!challenge) {
    return (
      <AppScaffold>
        <TopAppBar title={t('me.editTarget.title')} onBack={() => navigate('/me')} />
        <NoChallengeState />
      </AppScaffold>
    );
  }

  const targetBmiPreview = calculateBMI(targetWeightKg, heightCm);
  const hasValidAck = isUnderweightGoalAcknowledgementValid(latestAck, heightCm, currentWeightKg, targetWeightKg, targetBmiPreview);
  const evaluation = evaluateTargetWeightStatus({
    heightCm, currentWeightKg, targetWeightKg, hasValidAcknowledgement: hasValidAck,
  });
  const severity = isSeverelyUnderweightSafetyStatus(evaluation.safetyStatus) ? 'severely_underweight' as const : 'underweight' as const;
  const requiresAck = isUnderweightSafetyStatus(evaluation.safetyStatus) && !!targetWeightKg;
  const diffText = formatWeightDifference(currentWeightKg, targetWeightKg, unitWeight, lang);

  const applyTarget = (newTargetWeightKg: number) => {
    const newTargetBmi = calculateBMI(newTargetWeightKg, heightCm);
    const isUnderweight = newTargetBmi != null && classifyAdultBMI(newTargetBmi) === 'underweight';
    updateChallenge({
      targetWeightKg: newTargetWeightKg,
      restrictionReasons: withUnderweightTargetReason(challenge.restrictionReasons, isUnderweight),
    });
    setSavedNotice(true);
  };

  const save = () => {
    if (!targetWeightKg || (requiresAck && !hasValidAck)) return;
    applyTarget(targetWeightKg);
  };

  return (
    <AppScaffold>
      <TopAppBar title={t('me.editTarget.title')} onBack={() => navigate('/me')} />
      <div className="stack">
        <div className="card stack">
          <div className="row-between text-sm">
            <span className="text-muted">{t('onboarding.bodyData.height')}</span>
            <span className="font-bold">{heightCm != null ? `${heightCm.toFixed(0)} cm` : t('bmi.insufficientData')}</span>
          </div>
          <div className="row-between text-sm">
            <span className="text-muted">{t('onboarding.bodyData.currentWeight')}</span>
            <span className="font-bold">{currentWeightKg != null ? `${kgToDisplayWeight(currentWeightKg, unitWeight).toFixed(1)} ${unitWeight}` : t('bmi.insufficientData')}</span>
          </div>
          <div className="row-between text-sm">
            <span className="text-muted">{t('me.editTarget.currentTarget')}</span>
            <span className="font-bold">
              {challenge.targetWeightKg != null ? `${kgToDisplayWeight(challenge.targetWeightKg, unitWeight).toFixed(1)} ${unitWeight}` : t('me.editTarget.noTarget')}
            </span>
          </div>
        </div>

        <FormField label={`${t('onboarding.target.weight')} (${unitWeight})`}>
          <WeightField key={unitWeight} initialKg={targetWeightKg} unit={unitWeight} onChangeKg={(kg) => { setTargetWeightKg(kg); setSavedNotice(false); }} />
        </FormField>

        {targetWeightKg != null && heightCm != null && (
          <>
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

            {diffText && (
              <div className="card">
                <div className="text-sm">{diffText}</div>
              </div>
            )}

            <div className="card stack">
              <UnderweightAckFlow
                heightCm={heightCm}
                currentWeightKg={currentWeightKg}
                targetWeightKg={targetWeightKg}
                targetBmi={evaluation.targetBmi}
                requiresAck={requiresAck}
                hasValidAck={hasValidAck}
                severity={severity}
                unitWeight={unitWeight}
                onSaved={applyTarget}
              />
            </div>
          </>
        )}

        {!requiresAck && (
          <PrimaryButton onClick={save} disabled={!targetWeightKg}>{t('me.editTarget.save')}</PrimaryButton>
        )}

        {savedNotice && <div className="text-sm text-muted">✓ {t('me.editTarget.saved')}</div>}

        <div className="text-xs text-muted">{t('me.editTarget.futureOnlyNote')}</div>
      </div>
    </AppScaffold>
  );
}
