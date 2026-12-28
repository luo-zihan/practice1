import { useCallback, useEffect, useState } from 'react';
import { Navigate, useLocation, useNavigate } from 'react-router-dom';
import { AppScaffold, TopAppBar } from '../../components/layout';
import { CatCompanionCard, ChallengeProgressCard, TaskCard, WeeklyParticipationCard } from '../../components/cards';
import { QuickRecordButton } from '../../components/QuickRecordButton';
import { PrimaryButton, SecondaryButton } from '../../components/buttons';
import { BottomSheet, SavedToast } from '../../components/feedback';
import { FormField, TextInput } from '../../components/forms';
import { ActivityIcon, FoodIcon, SleepIcon, WaterIcon, WeightIcon } from '../../components/icons';
import { useI18n } from '../../i18n';
import { useChallengeStore } from '../../stores/challengeStore';
import { useTaskStore } from '../../stores/taskStore';
import { useRecordStore } from '../../stores/recordStore';
import { useRewardStore } from '../../stores/rewardStore';
import { useRoomStore } from '../../stores/roomStore';
import { useSettingsStore } from '../../stores/settingsStore';
import { useUiStore } from '../../stores/uiStore';
import { useUserStore } from '../../stores/userStore';
import { useRecalc } from '../../hooks/useRecalc';
import { useSavedToast } from '../../hooks/useSavedToast';
import { findTemplate } from '../../data/taskTemplates';
import { todayStr, offsetDateStr } from '../../services/dateUtil';
import { stageForDay, interruptionSeverity, hasActiveRestriction } from '../../services/challengeService';
import { kgToDisplayWeight, latestWeightKg } from '../../services/unitUtil';
import { isRestrictedRecommendationMode } from '../../utils/bmi';
import { todayWeightKg } from '../../utils/quickRecordSummary';
import { splitDurationLabel } from '../../utils/sleepInput';
import type { CatMood } from '../../data/catAssets';
import type { DailyStatus, TaskCategory, TaskTemplate } from '../../types';

const CATEGORY_TO_RECORD_ROUTE: Partial<Record<TaskCategory, string>> = {
  food: '/record/food',
  water: '/record/water',
  weight: '/record/weight',
  activity: '/record/exercise',
  sleep: '/record/sleep',
  mood: '/record/mood',
};

const WATER_PRESETS = [250, 500, 750];
const PARTICIPATED_STATUSES: DailyStatus[] = ['full', 'basic', 'participated'];
type QuickRecordCategory = 'food' | 'water' | 'weight' | 'activity' | 'sleep';

function catMessageKeyFor(challengeStatus: string, dayStatus: DailyStatus): string {
  if (challengeStatus === 'paused') return 'pause.body';
  if (dayStatus === 'rest') return 'restDay.body';
  if (dayStatus === 'recovery') return 'recoveryDay.body';
  return 'room.cat.tap1';
}

export default function HomePage() {
  const navigate = useNavigate();
  const location = useLocation();
  const { t } = useI18n();
  const { toastMessage, showSaved } = useSavedToast();
  const today = todayStr();
  const challenge = useChallengeStore((s) => s.challenge);
  const consecutiveUnrecorded = useChallengeStore((s) => s.consecutiveUnrecorded);
  const interruptionPending = useChallengeStore((s) => !!s.returnFlow.pendingSince);
  const ensureTasksForDate = useTaskStore((s) => s.ensureTasksForDate);
  const completeNavigateTask = useTaskStore((s) => s.completeNavigateTask);
  const dailyTasksMap = useTaskStore((s) => s.dailyTasks);
  const dayStatusMap = useTaskStore((s) => s.dayStatus);
  const tasks = dailyTasksMap[today] ?? [];
  const dayStatus = dayStatusMap[today] ?? 'unrecorded';
  const waterGoalMl = useSettingsStore((s) => s.waterGoalMl);
  const unitWeight = useSettingsStore((s) => s.unitWeight);
  const waterEntries = useRecordStore((s) => s.waterEntries);
  const weightEntries = useRecordStore((s) => s.weightEntries);
  const heightCm = useUserStore((s) => s.heightCm);
  const addWater = useRecordStore((s) => s.addWater);
  const undoLastWater = useRecordStore((s) => s.undoLastWater);
  const walletBalance = useRewardStore((s) => s.wallet.balance);
  const catAccessoryId = useRoomStore((s) => s.catAccessoryId);
  const pendingTaskCompletions = useUiStore((s) => s.pendingTaskCompletions);
  const recalc = useRecalc();
  const [sideOpen, setSideOpen] = useState(false);
  const [waterSheetOpen, setWaterSheetOpen] = useState(false);
  const [customWater, setCustomWater] = useState('');
  const [deferredToastCategory, setDeferredToastCategory] = useState<QuickRecordCategory | null>(null);

  const isPaused = challenge?.status === 'paused';

  // 五項快速紀錄共用的成功提示:若當下已經有任務首次達標的慶祝畫面要跳出來,
  // 先讓那個畫面顯示,提示延後到它被關閉(pendingTaskCompletions 清空)後才補顯示,
  // 不會同時搶畫面,也不會因此遺失這個提示
  const requestSaveToast = useCallback((category: QuickRecordCategory) => {
    if (useUiStore.getState().pendingTaskCompletions.length > 0) {
      setDeferredToastCategory(category);
    } else {
      showSaved(t(`quickRecord.saveSuccess.${category}`));
    }
  }, [showSaved, t]);

  // 每次進入首頁都重新同步一次挑戰 Day(App 層已經處理啟動與背景回前景,這裡補上「進入首頁」這個時機)
  useEffect(() => {
    useChallengeStore.getState().syncChallengeDayWithToday();
  }, []);

  // 今日任務池的安全模式:目前 BMI 過輕「或」既有限制(目標過輕、安全篩選高風險)任一觸發即生效
  const todayCurrentWeightKg = latestWeightKg(weightEntries);
  const todayRestrictedMode = isRestrictedRecommendationMode({
    heightCm, currentWeightKg: todayCurrentWeightKg, hasStoredRestriction: hasActiveRestriction(challenge?.restrictionReasons),
  });

  useEffect(() => {
    if (!challenge || challenge.status !== 'active') return;
    ensureTasksForDate(today, 'normal', challenge.goalType, challenge.safety, todayRestrictedMode);
  }, [challenge, today, ensureTasksForDate, todayRestrictedMode]);

  // 從飲食/體重/活動/睡眠快速紀錄儲存後導回首頁時,統一顯示對應的成功提示,並用 replace 清掉這個
  // 一次性的 state(改成 {}),避免使用者按上一頁/下一頁或重新整理時被重複觸發
  useEffect(() => {
    const state = location.state as { justSavedCategory?: QuickRecordCategory } | null;
    if (state?.justSavedCategory) {
      requestSaveToast(state.justSavedCategory);
      navigate('.', { replace: true, state: {} });
    }
  }, [location.state, navigate, requestSaveToast]);

  // 延後顯示的成功提示:等任務完成慶祝畫面關閉(佇列清空)後才補顯示
  useEffect(() => {
    if (deferredToastCategory && pendingTaskCompletions.length === 0) {
      showSaved(t(`quickRecord.saveSuccess.${deferredToastCategory}`));
      setDeferredToastCategory(null);
    }
  }, [pendingTaskCompletions, deferredToastCategory, showSaved, t]);

  if (!challenge) return <Navigate to="/onboarding/language" replace />;

  const stage = stageForDay(challenge.stages, challenge.currentDay);
  const mainTasks = tasks.filter((tsk) => tsk.role === 'main');
  const sideTasks = tasks.filter((tsk) => tsk.role !== 'main');
  const catMessage = t(catMessageKeyFor(challenge.status, dayStatus));
  // 優先順序:特殊今日狀態(暫停/休息/恢復) > 主線剛全部完成 > 還有未完成主線 > Day1歡迎 > 其他一般狀態
  const catMood: CatMood = challenge.status === 'paused' || dayStatus === 'rest' || dayStatus === 'recovery'
    ? 'idle'
    : mainTasks.length > 0 && mainTasks.every((tk) => tk.status === 'completed')
      ? 'cheer'
      : mainTasks.some((tk) => tk.status !== 'completed')
        ? 'thinking'
        : challenge.currentDay === 1
          ? 'wave'
          : 'idle';
  const todaysWaterEntries = waterEntries.filter((w) => w.date === today);
  const todayWaterTotal = todaysWaterEntries.reduce((a, w) => a + w.amountMl, 0);

  const weekDays = Array.from({ length: 7 }, (_, i) => {
    const d = offsetDateStr(-6 + i);
    const st = dayStatusMap[d];
    return { date: d, label: d.slice(8), active: !!st && PARTICIPATED_STATUSES.includes(st) };
  });

  // 五項今日摘要:飲食/活動/睡眠直接沿用 recordStore.getMetricsForDate,和任務進度用同一套公式,
  // 不另外重算;體重需要「今天那一筆」的實際數值(getMetricsForDate 只給筆數),另外用共用的
  // todayWeightKg() 從同一份 weightEntries 取值,不建立第二套資料來源
  const todayMetrics = useRecordStore.getState().getMetricsForDate(today);
  const todayMainWeightKg = todayWeightKg(weightEntries, today);
  const foodSummary = todayMetrics.food.mealCount > 0
    ? t('quickRecord.summary.food', { count: todayMetrics.food.mealCount })
    : t('quickRecord.summary.notRecorded');
  const waterSummary = t('quickRecord.summary.water', { ml: todayWaterTotal });
  const weightSummary = todayMainWeightKg != null
    ? t('quickRecord.summary.weight', { value: kgToDisplayWeight(todayMainWeightKg, unitWeight).toFixed(1), unit: unitWeight })
    : t('quickRecord.summary.notRecorded');
  const activitySummary = t('quickRecord.summary.activity', { minutes: todayMetrics.activity.minutesTotal });
  const sleepSummary = todayMetrics.sleep.mainDurationMinutes != null
    ? t('quickRecord.summary.sleep', splitDurationLabel(todayMetrics.sleep.mainDurationMinutes))
    : t('quickRecord.summary.notRecorded');

  const addWaterAmount = (amountMl: number) => {
    if (amountMl <= 0) return;
    addWater(today, amountMl);
    recalc(today);
    requestSaveToast('water');
  };
  const undoWater = () => {
    undoLastWater(today);
    recalc(today);
  };
  const addCustomWater = () => {
    const amount = Number(customWater);
    if (!customWater || !Number.isFinite(amount) || amount <= 0) return;
    addWaterAmount(amount);
    setCustomWater('');
  };

  // 依任務類別導向對應紀錄頁,由該紀錄自動觸發完成;沒有對應紀錄頁的任務(如純「任一種紀錄即可」的任務)
  // 就不提供完成按鈕,只能靠實際新增紀錄後由 recalc 自動判定完成
  const getActionHandler = (taskId: string, template: TaskTemplate): (() => void) | undefined => {
    if (template.completionType === 'navigate') {
      return () => completeNavigateTask(today, taskId, waterGoalMl, isPaused);
    }
    const route = CATEGORY_TO_RECORD_ROUTE[template.category];
    return route ? () => navigate(route) : undefined;
  };

  const waterSheet = (
    <BottomSheet open={waterSheetOpen} onClose={() => setWaterSheetOpen(false)} title={t('record.water.title')}>
      <div className="stack">
        <div className="row-between text-sm">
          <span className="text-muted">{t('record.water.todayTotal')}</span>
          <span className="font-bold">{todayWaterTotal} ml</span>
        </div>
        <div className="water-preset-grid">
          {WATER_PRESETS.map((amt) => (
            <SecondaryButton key={amt} onClick={() => addWaterAmount(amt)}>+{amt}ml</SecondaryButton>
          ))}
        </div>
        <FormField label={t('record.water.custom')}>
          <div className="row water-custom-row">
            <TextInput type="number" inputMode="numeric" min={1} value={customWater} onChange={(e) => setCustomWater(e.target.value)} />
            <PrimaryButton style={{ width: 'auto', flexShrink: 0 }} onClick={addCustomWater}>{t('common.add')}</PrimaryButton>
          </div>
        </FormField>
        <div style={{ textAlign: 'right' }}>
          <SecondaryButton className="water-undo-btn" onClick={undoWater} disabled={todaysWaterEntries.length === 0}>
            {t('record.water.undoLast')}
          </SecondaryButton>
        </div>
      </div>
    </BottomSheet>
  );

  if (challenge.status === 'paused') {
    return (
      <AppScaffold>
        <TopAppBar
          title={t('app.name')}
          right={<span className="text-sm" style={{ color: 'var(--color-token)' }}>✨ {walletBalance}</span>}
        />
        <div className="stack">
          <div className="safety-alert"><div className="text-sm">{t('home.pausedBanner')}</div></div>
          <CatCompanionCard message={catMessage} mood={catMood} size="hero" accessoryId={catAccessoryId} accessoryPlacement="homeCard" />
          <div className="section-title">{t('home.quickRecord.title')}</div>
          <div className="quick-record-grid">
            <QuickRecordButton icon={<FoodIcon />} label={t('quickRecord.food')} summary={foodSummary} onClick={() => navigate('/record/food?from=home')} />
            <QuickRecordButton icon={<WaterIcon />} label={t('quickRecord.water')} summary={waterSummary} onClick={() => setWaterSheetOpen(true)} />
            <QuickRecordButton icon={<WeightIcon />} label={t('quickRecord.weight')} summary={weightSummary} onClick={() => navigate('/record/weight?from=home')} />
            <QuickRecordButton icon={<ActivityIcon />} label={t('quickRecord.activity')} summary={activitySummary} onClick={() => navigate('/record/exercise?from=home')} />
            <QuickRecordButton icon={<SleepIcon />} label={t('quickRecord.sleep')} summary={sleepSummary} onClick={() => navigate('/record/sleep?from=home')} />
          </div>
          <SecondaryButton onClick={() => navigate('/pause')}>{t('pause.resume')}</SecondaryButton>
        </div>
        {waterSheet}
        <SavedToast message={toastMessage} />
      </AppScaffold>
    );
  }

  return (
    <AppScaffold>
      <TopAppBar
        title={t('app.name')}
        right={<span className="text-sm" style={{ color: 'var(--color-token)' }}>✨ {walletBalance}</span>}
      />
      <div className="stack">
        {interruptionPending && (
          <div className="safety-alert stack">
            <div className="text-sm">{t('return.welcome.title')}</div>
            {interruptionSeverity(consecutiveUnrecorded) && (
              <div className="text-xs text-muted">{t(`return.interruption.${interruptionSeverity(consecutiveUnrecorded)}`)}</div>
            )}
            <SecondaryButton onClick={() => navigate('/return')}>{t('return.welcome.title')}</SecondaryButton>
          </div>
        )}
        {challenge.status === 'completed' && (
          <div className="safety-alert stack">
            <div className="text-sm">{t('home.challengeCompleteBanner')}</div>
            <SecondaryButton onClick={() => navigate('/challenge-complete')}>{t('home.viewFinalReport')}</SecondaryButton>
          </div>
        )}
        {dayStatus === 'rest' && <div className="safety-alert"><div className="text-sm">{t('home.restDayBanner')}</div></div>}
        {dayStatus === 'recovery' && <div className="safety-alert"><div className="text-sm">{t('home.recoveryDayBanner')}</div></div>}

        {/* 首屏頂部區塊:今日狀態一句話 + 進度 + 黑貓主卡,間距收緊讓主線任務能提早進入視野 */}
        <div className="stack" style={{ gap: 8 }}>
          <div className="text-sm text-muted">
            {t('home.day', { day: challenge.currentDay })} · {t('home.stage', { stage: t(`stage.${stage.key}`) })}
          </div>
          <ChallengeProgressCard stages={challenge.stages} currentDay={challenge.currentDay} durationDays={challenge.durationDays} />
          <CatCompanionCard message={catMessage} mood={catMood} size="hero" accessoryId={catAccessoryId} accessoryPlacement="homeCard" />
        </div>

        <div className="section-title">{t('home.mainTasks.title')}</div>
        {mainTasks.length === 0 ? (
          <div className="text-sm text-muted">{t('home.emptyMain')}</div>
        ) : (
          <div className="stack">
            {mainTasks.map((tsk) => {
              const template = findTemplate(tsk.taskCode);
              if (!template) return null;
              return (
                <TaskCard
                  key={tsk.id}
                  task={tsk}
                  template={template}
                  onComplete={getActionHandler(tsk.id, template)}
                  onMore={() => {}}
                />
              );
            })}
          </div>
        )}

        <div className="section-title">{t('home.quickRecord.title')}</div>
        <div className="quick-record-grid">
          <QuickRecordButton icon={<FoodIcon />} label={t('quickRecord.food')} summary={foodSummary} onClick={() => navigate('/record/food?from=home')} />
          <QuickRecordButton icon={<WaterIcon />} label={t('quickRecord.water')} summary={waterSummary} onClick={() => setWaterSheetOpen(true)} />
          <QuickRecordButton icon={<WeightIcon />} label={t('quickRecord.weight')} summary={weightSummary} onClick={() => navigate('/record/weight?from=home')} />
          <QuickRecordButton icon={<ActivityIcon />} label={t('quickRecord.activity')} summary={activitySummary} onClick={() => navigate('/record/exercise?from=home')} />
          <QuickRecordButton icon={<SleepIcon />} label={t('quickRecord.sleep')} summary={sleepSummary} onClick={() => navigate('/record/sleep?from=home')} />
        </div>

        <div className="section-title">{t('home.statusAdjust.title')}</div>
        <div className="row wrap">
          <SecondaryButton style={{ width: 'auto' }} onClick={() => navigate('/rest-day')}>{t('home.statusAdjust.rest')}</SecondaryButton>
          <SecondaryButton style={{ width: 'auto' }} onClick={() => navigate('/recovery-day')}>{t('home.statusAdjust.recovery')}</SecondaryButton>
          <SecondaryButton style={{ width: 'auto' }} onClick={() => navigate('/pause')}>{t('home.statusAdjust.pause')}</SecondaryButton>
        </div>

        {sideTasks.length > 0 && (
          <>
            <div className="row-between">
              <div className="section-title" style={{ margin: 0 }}>{t('home.sideTasks.title')}</div>
              <SecondaryButton style={{ width: 'auto' }} onClick={() => setSideOpen((v) => !v)}>
                {sideOpen ? t('common.close') : t('common.viewMore')}
              </SecondaryButton>
            </div>
            {sideOpen && (
              <div className="stack">
                {sideTasks.map((tsk) => {
                  const template = findTemplate(tsk.taskCode);
                  if (!template) return null;
                  return (
                    <TaskCard
                      key={tsk.id}
                      task={tsk}
                      template={template}
                      onComplete={getActionHandler(tsk.id, template)}
                      onMore={() => {}}
                    />
                  );
                })}
              </div>
            )}
          </>
        )}

        <button type="button" onClick={() => navigate('/insights')} style={{ all: 'unset', cursor: 'pointer' }} aria-label={t('nav.insights')}>
          <WeeklyParticipationCard days={weekDays} />
        </button>
      </div>
      {waterSheet}
      <SavedToast message={toastMessage} />
    </AppScaffold>
  );
}
