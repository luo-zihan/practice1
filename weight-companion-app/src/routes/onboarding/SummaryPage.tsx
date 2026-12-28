import { useNavigate } from 'react-router-dom';
import { OnboardingLayout } from './OnboardingLayout';
import { PrimaryButton } from '../../components/buttons';
import { useI18n } from '../../i18n';
import { useUserStore } from '../../stores/userStore';
import { useSettingsStore } from '../../stores/settingsStore';
import { useChallengeStore } from '../../stores/challengeStore';
import { useTaskStore } from '../../stores/taskStore';
import { useRecordStore } from '../../stores/recordStore';
import { useSafetyStore } from '../../stores/safetyStore';
import { createChallenge, hasActiveRestriction, isHighRisk } from '../../services/challengeService';
import { todayStr, formatLocalTimeInputValue } from '../../services/dateUtil';
import { formatWeightDifference, kgToDisplayWeight } from '../../services/unitUtil';
import {
  calculateBMI, classifyAdultBMI, evaluateCurrentWeightSafetyStatus, evaluateTargetWeightStatus,
  isRestrictedRecommendationMode, isUnderweightSafetyStatus, pickCurrentWeightSummaryMessageKey,
} from '../../utils/bmi';
import { isUnderweightGoalAcknowledgementValid } from '../../utils/underweightAcknowledgement';
import type { SafetyScreening } from '../../types';

const EMPTY_SAFETY: SafetyScreening = {
  exerciseLimit: false, fluidLimit: false, eatingConcern: false, pregnancyOrNursing: false,
  professionalGuidance: false, unsure: false, preferNotToSay: false,
};

export default function SummaryPage() {
  const navigate = useNavigate();
  const { t, lang } = useI18n();
  const unitWeight = useSettingsStore((s) => s.unitWeight);
  const draft = useUserStore((s) => s.draft);
  const completeOnboarding = useUserStore((s) => s.completeOnboarding);
  const setCatTone = useSettingsStore((s) => s.setCatTone);
  const updateNotifications = useSettingsStore((s) => s.updateNotifications);
  const waterGoalMl = useSettingsStore((s) => s.waterGoalMl);
  const setChallenge = useChallengeStore((s) => s.setChallenge);
  const ensureTasksForDate = useTaskStore((s) => s.ensureTasksForDate);
  const recalcDate = useTaskStore((s) => s.recalcDate);
  const setHeightCm = useUserStore((s) => s.setHeightCm);
  const addWeight = useRecordStore((s) => s.addWeight);
  const latestAck = useSafetyStore((s) => s.latestAcknowledgement());

  const safety = draft.safety ?? EMPTY_SAFETY;
  const goalType = draft.goalType ?? 'habit';
  const difficulty = draft.difficulty ?? 'normal';
  const catTone = draft.catTone ?? 'gentle';
  const durationDays = draft.durationDays ?? 90;
  const bmi = calculateBMI(draft.currentWeightKg, draft.heightCm);
  const targetBmi = calculateBMI(draft.targetWeightKg, draft.heightCm);
  const hasValidAck = isUnderweightGoalAcknowledgementValid(latestAck, draft.heightCm, draft.currentWeightKg, draft.targetWeightKg, targetBmi);
  const targetEvaluation = evaluateTargetWeightStatus({
    heightCm: draft.heightCm, currentWeightKg: draft.currentWeightKg, targetWeightKg: draft.targetWeightKg, hasValidAcknowledgement: hasValidAck,
  });
  // 過輕目標(不論是否已完成知情確認)一律讓任務推薦維持安全模式,和既有安全篩選的高風險旗標用「或」合併,兩者互不覆蓋
  const targetRestricted = isUnderweightSafetyStatus(targetEvaluation.safetyStatus);
  // 目前體重過輕的安全狀態,和上面的目標評估完全分開判斷(不共用知情確認資料)
  const currentSafety = evaluateCurrentWeightSafetyStatus({ heightCm: draft.heightCm, currentWeightKg: draft.currentWeightKg });
  const currentSummaryKey = pickCurrentWeightSummaryMessageKey(currentSafety.status);
  // 安全推薦模式:目前 BMI 過輕「或」目標 BMI 過輕,任一觸發即生效,只顯示一次、不重複
  const underweightRestricted = isRestrictedRecommendationMode({
    heightCm: draft.heightCm, currentWeightKg: draft.currentWeightKg, hasStoredRestriction: targetRestricted,
  });

  const confirm = () => {
    const challenge = createChallenge({
      durationDays,
      goalType,
      targetWeightKg: draft.targetWeightKg,
      startWeightKg: draft.currentWeightKg,
      setupMode: draft.setupMode ?? 'quick',
      difficulty,
      catTone,
      safety,
    });
    if (targetRestricted && !challenge.restrictionReasons.includes('underweight_target')) {
      challenge.restrictionReasons = [...challenge.restrictionReasons, 'underweight_target'];
    }
    setChallenge(challenge);
    useChallengeStore.getState().syncChallengeDayWithToday();
    setCatTone(catTone);
    if (draft.notificationsOptIn !== undefined) {
      updateNotifications({ generalEnabled: draft.notificationsOptIn });
    }
    if (draft.heightCm) setHeightCm(draft.heightCm);
    if (draft.currentWeightKg) {
      addWeight({
        date: todayStr(), time: formatLocalTimeInputValue(), weightKg: draft.currentWeightKg, context: 'other', isOutlierConfirmed: true,
      });
    }

    const today = todayStr();
    // day1 任務也要套用「目前 BMI 過輕」這一層安全模式,不能只看已寫入 restrictionReasons 的目標過輕旗標
    ensureTasksForDate(today, 'day1', goalType, safety, isRestrictedRecommendationMode({
      heightCm: draft.heightCm, currentWeightKg: draft.currentWeightKg, hasStoredRestriction: hasActiveRestriction(challenge.restrictionReasons),
    }));
    recalcDate(today, waterGoalMl, false);

    completeOnboarding();
    navigate('/home');
  };

  return (
    <OnboardingLayout step="summary" title={t('onboarding.summary.title')}>
      <div className="card stack">
        <div className="row-between">
          <span className="text-sm text-muted">{t('onboarding.summary.durationLabel')}</span>
          <span className="font-bold">{durationDays}</span>
        </div>
        <div className="row-between">
          <span className="text-sm text-muted">{t('onboarding.summary.goalLabel')}</span>
          <span className="font-bold">{t(`onboarding.goal.${goalType}`)}</span>
        </div>
        <div className="row-between">
          <span className="text-sm text-muted">{t('onboarding.summary.difficultyLabel')}</span>
          <span className="font-bold">{t(`onboarding.difficulty.${difficulty}`)}</span>
        </div>
        <div className="row-between">
          <span className="text-sm text-muted">{t('onboarding.summary.catToneLabel')}</span>
          <span className="font-bold">{t(`onboarding.catTone.${catTone}`)}</span>
        </div>
      </div>
      {/* A. 目前狀態 */}
      <div className="section-title">{t('onboarding.summary.currentStateTitle')}</div>
      <div className="card stack">
        <div className="row-between text-sm">
          <span className="text-muted">{t('onboarding.bodyData.height')}</span>
          <span className="font-bold">{draft.heightCm != null ? `${draft.heightCm.toFixed(0)} cm` : t('bmi.insufficientData')}</span>
        </div>
        <div className="row-between text-sm">
          <span className="text-muted">{t('onboarding.bodyData.currentWeight')}</span>
          <span className="font-bold">{draft.currentWeightKg != null ? `${kgToDisplayWeight(draft.currentWeightKg, unitWeight).toFixed(1)} ${unitWeight}` : t('bmi.insufficientData')}</span>
        </div>
        <div className="row-between text-sm">
          <span className="text-muted">{t('bmi.current.title')}</span>
          <span className="font-bold">{bmi != null ? bmi.toFixed(1) : t('bmi.insufficientData')}</span>
        </div>
        {bmi != null && (
          <div className="row-between text-sm">
            <span className="text-muted">{t('bmi.current.statusLabel')}</span>
            <span className="font-bold">{t(`bmi.status.${classifyAdultBMI(bmi)}`)}</span>
          </div>
        )}
        {currentSummaryKey && <div className="text-xs text-muted">{t(currentSummaryKey)}</div>}
      </div>

      {/* B. 目標狀態 */}
      {draft.targetWeightKg != null && (
        <>
          <div className="section-title">{t('onboarding.summary.targetStateTitle')}</div>
          <div className="card stack">
            <div className="row-between text-sm">
              <span className="text-muted">{t('onboarding.target.weight')}</span>
              <span className="font-bold">{kgToDisplayWeight(draft.targetWeightKg, unitWeight).toFixed(1)} {unitWeight}</span>
            </div>
            <div className="row-between text-sm">
              <span className="text-muted">{t('bmi.target.title')}</span>
              <span className="font-bold">{targetBmi != null ? targetBmi.toFixed(1) : t('bmi.insufficientData')}</span>
            </div>
            {targetEvaluation.targetBmiStatus && (
              <div className="row-between text-sm">
                <span className="text-muted">{t('bmi.target.statusLabel')}</span>
                <span className="font-bold">{t(`bmi.status.${targetEvaluation.targetBmiStatus}`)}</span>
              </div>
            )}
            {formatWeightDifference(draft.currentWeightKg, draft.targetWeightKg, unitWeight, lang) && (
              <div className="text-xs text-muted">{formatWeightDifference(draft.currentWeightKg, draft.targetWeightKg, unitWeight, lang)}</div>
            )}
          </div>
        </>
      )}

      {/* C. 安全推薦狀態 */}
      {isHighRisk(safety) && (
        <div className="safety-alert">
          <div className="text-sm">{t('onboarding.summary.restrictedNotice')}</div>
        </div>
      )}
      {underweightRestricted && (
        <>
          <div className="section-title">{t('onboarding.summary.safetyStateTitle')}</div>
          <div className="card stack">
            <div className="font-bold text-sm">{t('safety.recommendationLimits.title')}</div>
            <div className="text-xs text-muted">{t('safety.recommendationLimits.body')}</div>
          </div>
        </>
      )}

      <PrimaryButton onClick={confirm}>{t('onboarding.summary.createChallenge')}</PrimaryButton>
    </OnboardingLayout>
  );
}
