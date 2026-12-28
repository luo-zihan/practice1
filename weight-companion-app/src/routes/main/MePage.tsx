import { useNavigate } from 'react-router-dom';
import { AppScaffold, TopAppBar } from '../../components/layout';
import { SettingRow, ToggleRow, SegmentedControl, HeightField } from '../../components/forms';
import { SecondaryButton } from '../../components/buttons';
import { BmiSummary } from '../../components/cards';
import { useI18n } from '../../i18n';
import { useSettingsStore } from '../../stores/settingsStore';
import { useUserStore } from '../../stores/userStore';
import { useChallengeStore } from '../../stores/challengeStore';
import { useTaskStore } from '../../stores/taskStore';
import { useRecordStore } from '../../stores/recordStore';
import { useRewardStore } from '../../stores/rewardStore';
import { useRoomStore } from '../../stores/roomStore';
import { usePrototypeStore, isPrototypeToolsEnabled } from '../../stores/prototypeStore';
import { useUiStore } from '../../stores/uiStore';
import { useSafetyStore } from '../../stores/safetyStore';
import { todayStr } from '../../services/dateUtil';
import { hasActiveRestriction } from '../../services/challengeService';
import { kgToDisplayWeight, latestWeightKg } from '../../services/unitUtil';
import {
  calculateBMI, calculateNormalWeightRange, calculateWeightToNormalUpperBound, classifyAdultBMI,
  evaluateCurrentWeightSafetyStatus, evaluateTargetWeightStatus, isRestrictedRecommendationMode,
  pickCurrentWeightSummaryMessageKey, pickTargetSummaryMessageKey,
} from '../../utils/bmi';
import { isUnderweightGoalAcknowledgementValid } from '../../utils/underweightAcknowledgement';
import { APP_VERSION, CURRENT_BACKUP_SCHEMA_VERSION } from '../../constants/version';
import { CURRENT_DATA_SCHEMA_VERSION } from '../../services/storageService';

export default function MePage() {
  const navigate = useNavigate();
  const { t } = useI18n();
  const language = useSettingsStore((s) => s.language);
  const setLanguage = useSettingsStore((s) => s.setLanguage);
  const unitWeight = useSettingsStore((s) => s.unitWeight);
  const heightCm = useUserStore((s) => s.heightCm);
  const setHeightCm = useUserStore((s) => s.setHeightCm);
  const weightEntries = useRecordStore((s) => s.weightEntries);
  const theme = useSettingsStore((s) => s.theme);
  const setTheme = useSettingsStore((s) => s.setTheme);
  const catTone = useSettingsStore((s) => s.catTone);
  const setCatTone = useSettingsStore((s) => s.setCatTone);
  const reduceMotion = useSettingsStore((s) => s.reduceMotion);
  const setReduceMotion = useSettingsStore((s) => s.setReduceMotion);
  const calorieMode = useSettingsStore((s) => s.calorieMode);
  const setCalorieMode = useSettingsStore((s) => s.setCalorieMode);
  const roomAddPurchasedOnly = useRoomStore((s) => s.addPurchasedOnly);
  const roomPlaceAsset = useRoomStore((s) => s.placeAsset);
  const announceTaskCompletions = useUiStore((s) => s.announceTaskCompletions);
  const loadFixture = usePrototypeStore((s) => s.loadFixture);
  const setPendingRoomEditSeed = usePrototypeStore((s) => s.setPendingRoomEditSeed);
  const simulateNextDay = useChallengeStore((s) => s.simulateNextDay);
  const challenge = useChallengeStore((s) => s.challenge);
  const todayDayStatus = useTaskStore((s) => s.dayStatus[todayStr()] ?? 'unrecorded');
  const latestAck = useSafetyStore((s) => s.latestAcknowledgement());

  const fmt = (kg: number) => kgToDisplayWeight(kg, unitWeight).toFixed(1);
  const currentWeightKg = latestWeightKg(weightEntries);
  const bmi = calculateBMI(currentWeightKg, heightCm);
  const bmiStatus = bmi != null ? classifyAdultBMI(bmi) : null;
  const targetWeightKg = challenge?.targetWeightKg;
  const targetBmi = calculateBMI(targetWeightKg, heightCm);
  const targetBmiStatus = targetBmi != null ? classifyAdultBMI(targetBmi) : null;
  const normalRange = calculateNormalWeightRange(heightCm);
  const distanceToUpper = calculateWeightToNormalUpperBound(currentWeightKg, heightCm);
  const showDistanceToUpper = distanceToUpper != null && (bmiStatus === 'overweight' || bmiStatus === 'obesity');
  const hasValidAck = isUnderweightGoalAcknowledgementValid(latestAck, heightCm, currentWeightKg, targetWeightKg, targetBmi);
  const targetEvaluation = evaluateTargetWeightStatus({
    heightCm, currentWeightKg, targetWeightKg, hasValidAcknowledgement: hasValidAck,
  });
  const targetSummaryKey = pickTargetSummaryMessageKey(targetEvaluation.safetyStatus);
  // 目前體重過輕的安全狀態,和上面的目標 BMI 評估完全分開(不共用知情確認資料),
  // 身高/目前體重每次 render 都是最新值,兩者任一有變動就會自然重新判定
  const currentSafety = evaluateCurrentWeightSafetyStatus({ heightCm, currentWeightKg });
  const currentSummaryKey = pickCurrentWeightSummaryMessageKey(currentSafety.status);
  // 安全推薦模式:目前 BMI 過輕「或」既有限制(目標過輕、安全篩選高風險)任一觸發即生效,只顯示一次,不重複
  const restrictedMode = isRestrictedRecommendationMode({
    heightCm, currentWeightKg, hasStoredRestriction: hasActiveRestriction(challenge?.restrictionReasons),
  });

  return (
    <AppScaffold>
      <TopAppBar title={t('me.title')} />
      <div className="stack">
        <div className="section-title">{t('me.preferences')}</div>
        <SettingRow
          label={t('me.language')}
          right={
            <SegmentedControl
              ariaLabel={t('me.language')}
              value={language}
              onChange={setLanguage}
              options={[{ value: 'zh-TW', label: 'TW' }, { value: 'zh-CN', label: 'CN' }, { value: 'en', label: 'EN' }]}
            />
          }
        />
        <SettingRow
          label={t('me.theme')}
          right={
            <SegmentedControl
              ariaLabel={t('me.theme')}
              value={theme}
              onChange={setTheme}
              options={[
                { value: 'light', label: t('me.theme.light') },
                { value: 'dark', label: t('me.theme.dark') },
                { value: 'system', label: t('me.theme.system') },
              ]}
            />
          }
        />
        <SettingRow
          label={t('me.catTone')}
          right={
            <SegmentedControl
              ariaLabel={t('me.catTone')}
              value={catTone}
              onChange={setCatTone}
              options={[
                { value: 'gentle', label: t('onboarding.catTone.gentle') },
                { value: 'coach', label: t('onboarding.catTone.coach') },
                { value: 'energetic', label: t('onboarding.catTone.energetic') },
                { value: 'quiet', label: t('onboarding.catTone.quiet') },
              ]}
            />
          }
        />
        <ToggleRow label={t('me.reduceMotion')} checked={reduceMotion} onChange={setReduceMotion} />
        <SettingRow
          label={t('me.calorieMode')}
          right={
            <SegmentedControl
              ariaLabel={t('me.calorieMode')}
              value={calorieMode}
              onChange={setCalorieMode}
              options={[
                { value: 'range', label: t('me.calorieMode.range') },
                { value: 'loggedOnly', label: t('me.calorieMode.loggedOnly') },
                { value: 'hidden', label: t('me.calorieMode.hidden') },
                { value: 'custom', label: t('me.calorieMode.custom') },
              ]}
            />
          }
        />

        <div className="section-title">{t('me.tracking')}</div>
        <div className="card stack">
          <SettingRow
            label={t('onboarding.bodyData.height')}
            desc={t('me.height.desc')}
            right={<HeightField key={unitWeight} initialCm={heightCm} unit={unitWeight} onChangeCm={setHeightCm} />}
          />
          <div className="row-between text-sm">
            <span className="text-muted">{t('me.currentWeight')}</span>
            <span>{currentWeightKg != null ? `${fmt(currentWeightKg)} ${unitWeight}` : t('bmi.insufficientData')}</span>
          </div>
          <SecondaryButton style={{ width: 'auto' }} onClick={() => navigate('/record/weight')}>{t('me.updateWeight')}</SecondaryButton>
        </div>
        <BmiSummary bmi={bmi} heightCm={heightCm} weightKg={currentWeightKg} />

        <div className="card stack">
          <div className="row-between text-sm">
            <span className="text-muted">{t('onboarding.target.weight')}</span>
            <span className="font-bold">{targetWeightKg != null ? `${fmt(targetWeightKg)} ${unitWeight}` : t('bmi.insufficientData')}</span>
          </div>
          <div className="row-between text-sm">
            <span className="text-muted">{t('bmi.target.title')}</span>
            <span className="font-bold">{targetBmi != null ? targetBmi.toFixed(1) : t('bmi.insufficientData')}</span>
          </div>
          {targetBmiStatus && (
            <div className="row-between text-sm">
              <span className="text-muted">{t('bmi.target.statusLabel')}</span>
              <span className="font-bold">{t(`bmi.status.${targetBmiStatus}`)}</span>
            </div>
          )}
        </div>

        {normalRange && (
          <div className="card stack">
            <div className="text-sm">{t('bmi.normalRange.text', { min: fmt(normalRange.minKg), max: fmt(normalRange.maxKg) })}</div>
            <div className="text-xs text-muted">{t('bmi.normalRange.note')}</div>
          </div>
        )}

        {(showDistanceToUpper || targetSummaryKey || currentSummaryKey) && (
          <div className="card stack">
            <div className="font-bold text-sm">{t('bmi.healthSummary.title')}</div>
            {showDistanceToUpper && <div className="text-sm">{t('bmi.distanceToNormal.text', { diff: fmt(distanceToUpper!) })}</div>}
            {currentSummaryKey && <div className="text-sm">{t(currentSummaryKey)}</div>}
            {targetSummaryKey && <div className="text-sm">{t(targetSummaryKey)}</div>}
          </div>
        )}
        {restrictedMode && (
          <div className="card stack">
            <div className="font-bold text-sm">{t('safety.restrictedMode.title')}</div>
            <div className="text-xs text-muted">{t('safety.restrictedMode.body')}</div>
          </div>
        )}

        {challenge && (
          <>
            <div className="section-title">{t('me.currentChallenge')}</div>
            <SecondaryButton onClick={() => navigate('/me/challenge/target-weight')}>{t('me.editTarget.title')}</SecondaryButton>
          </>
        )}

        <div className="section-title">{t('me.privacyData')}</div>
        <SecondaryButton onClick={() => navigate('/backup')}>{t('me.backup')}</SecondaryButton>

        <div className="section-title">{t('me.legal.section')}</div>
        <SecondaryButton onClick={() => navigate('/me/disclaimer')}>{t('me.legal.disclaimer')}</SecondaryButton>
        <SecondaryButton onClick={() => navigate('/me/privacy')}>{t('me.legal.privacy')}</SecondaryButton>
        <SecondaryButton onClick={() => navigate('/me/terms')}>{t('me.legal.terms')}</SecondaryButton>

        {isPrototypeToolsEnabled() && (
          <>
            <div className="section-title">{t('me.prototypeTools')}</div>
            <SecondaryButton onClick={() => simulateNextDay(todayDayStatus === 'paused' ? 'unrecorded' : todayDayStatus)}>
              {t('home.simulateNextDay')}
            </SecondaryButton>
            <SecondaryButton onClick={() => { loadFixture('D'); navigate('/report/final'); }}>{t('me.loadCompletedFixture')}</SecondaryButton>
            <SecondaryButton onClick={() => useRewardStore.setState((s) => ({ wallet: { ...s.wallet, balance: 500 } }))}>
              {t('me.prototype.shopNormalBalance')}
            </SecondaryButton>
            <SecondaryButton onClick={() => useRewardStore.setState((s) => ({ wallet: { ...s.wallet, balance: 50 } }))}>
              {t('me.prototype.shopLowBalance')}
            </SecondaryButton>
            <SecondaryButton onClick={() => roomAddPurchasedOnly('plant_small', 90)}>
              {t('me.prototype.shopOwnsItem')}
            </SecondaryButton>
            <SecondaryButton onClick={() => { setPendingRoomEditSeed(true); navigate('/room/edit'); }}>
              {t('me.prototype.roomUnsavedChanges')}
            </SecondaryButton>
            <SecondaryButton onClick={() => { roomAddPurchasedOnly('wood_table', 260); roomPlaceAsset('wood_table'); navigate('/room'); }}>
              {t('me.prototype.roomWithPurchased')}
            </SecondaryButton>
            {/* DEV 專用人工驗收輔助:只把 wood_floor 加入目前瀏覽器的房間資產庫(inventory),
                不呼叫 addPurchasedOnly、不寫入 purchases、不動 rewardStore 錢包餘額,
                也不會誤觸發「首次購買」成就——完全不是正式購買流程,只在此 Prototype 測試工具區塊
                (isPrototypeToolsEnabled() 已包住整段,production build 一律不渲染)。 */}
            <SecondaryButton onClick={() => useRoomStore.setState((s) => (s.inventory.includes('wood_floor') ? s : { inventory: [...s.inventory, 'wood_floor'] }))}>
              {t('me.prototype.roomWoodFloorInventory')}
            </SecondaryButton>
            <SecondaryButton
              onClick={() => announceTaskCompletions([
                { taskId: `test_${Date.now()}`, titleKey: 'task.day1_main_first_record.title', rewardAmount: 10 },
              ])}
            >
              {t('me.testTaskCompleteOverlay')}
            </SecondaryButton>
          </>
        )}

        <div className="section-title">{t('me.about.section')}</div>
        <div className="card stack">
          <div className="row-between text-sm">
            <span className="text-muted">{t('app.name')}</span>
            <span className="font-bold">{APP_VERSION}</span>
          </div>
          <div className="row-between text-sm">
            <span className="text-muted">{t('me.about.appVersion')}</span>
            <span className="font-bold">{APP_VERSION}</span>
          </div>
          <div className="row-between text-sm">
            <span className="text-muted">{t('me.about.dataSchemaVersion')}</span>
            <span className="font-bold">{CURRENT_DATA_SCHEMA_VERSION}</span>
          </div>
          <div className="row-between text-sm">
            <span className="text-muted">{t('me.about.backupSchemaVersion')}</span>
            <span className="font-bold">{CURRENT_BACKUP_SCHEMA_VERSION}</span>
          </div>
        </div>
      </div>
    </AppScaffold>
  );
}
