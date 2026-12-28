import { useEffect, useState, type ReactNode } from 'react';
import { Navigate, Route, Routes } from 'react-router-dom';
import { I18nContext, translate } from './i18n';
import { useSettingsStore } from './stores/settingsStore';
import { useUserStore } from './stores/userStore';
import { useChallengeStore } from './stores/challengeStore';
import { checkLocalDataIntegrity } from './services/validationService';
import { setSchemaVersion } from './services/storageService';
import DataIntegrityErrorPage from './routes/DataIntegrityErrorPage';
import LanguagePage from './routes/onboarding/LanguagePage';
import WelcomePage from './routes/onboarding/WelcomePage';
import AgePage from './routes/onboarding/AgePage';
import SafetyPage from './routes/onboarding/SafetyPage';
import ModePage from './routes/onboarding/ModePage';
import GoalPage from './routes/onboarding/GoalPage';
import BodyDataPage from './routes/onboarding/BodyDataPage';
import TargetWeightPage from './routes/onboarding/TargetWeightPage';
import DurationPage from './routes/onboarding/DurationPage';
import CatStylePage from './routes/onboarding/CatStylePage';
import NotificationsPage from './routes/onboarding/NotificationsPage';
import SummaryPage from './routes/onboarding/SummaryPage';
import HomePage from './routes/main/HomePage';
import CalendarPage from './routes/main/CalendarPage';
import RoomPage from './routes/main/RoomPage';
import MePage from './routes/main/MePage';
import EditTargetWeightPage from './routes/me/EditTargetWeightPage';
import CalendarDetailPage from './routes/CalendarDetailPage';
import RestDayPage from './routes/RestDayPage';
import RecoveryDayPage from './routes/RecoveryDayPage';
import FoodRecordPage from './routes/record/FoodRecordPage';
import WaterRecordPage from './routes/record/WaterRecordPage';
import WeightRecordPage from './routes/record/WeightRecordPage';
import ExerciseRecordPage from './routes/record/ExerciseRecordPage';
import SleepRecordPage from './routes/record/SleepRecordPage';
import MoodRecordPage from './routes/record/MoodRecordPage';
import CycleRecordPage from './routes/record/CycleRecordPage';
import CravingRecordPage from './routes/record/CravingRecordPage';
import MeasurementRecordPage from './routes/record/MeasurementRecordPage';
import OverviewPage from './routes/insights/OverviewPage';
import HabitsPage from './routes/insights/HabitsPage';
import BodyPage from './routes/insights/BodyPage';
import AssociationsPage from './routes/insights/AssociationsPage';
import ReportsPage from './routes/insights/ReportsPage';
import WeeklyReviewDetailPage from './routes/insights/WeeklyReviewDetailPage';
import RoomEditPage from './routes/room/RoomEditPage';
import InventoryPage from './routes/room/InventoryPage';
import ShopPage from './routes/room/ShopPage';
import CatPage from './routes/room/CatPage';
import AchievementsPage from './routes/room/AchievementsPage';
import MemoriesPage from './routes/room/MemoriesPage';
import PausePage from './routes/PausePage';
import ReturnPage from './routes/ReturnPage';
import WeeklyReviewPage from './routes/WeeklyReviewPage';
import WeeklyPlanPage from './routes/WeeklyPlanPage';
import StageCompletePage from './routes/StageCompletePage';
import ChallengeCompletePage from './routes/ChallengeCompletePage';
import FinalReportPage from './routes/FinalReportPage';
import NotFoundPage from './routes/NotFoundPage';
import BackupRestorePage from './routes/BackupRestorePage';
import HealthDisclaimerPage from './routes/HealthDisclaimerPage';
import PrivacyPolicyPage from './routes/PrivacyPolicyPage';
import TermsPage from './routes/TermsPage';
import { TaskCompleteOverlay } from './components/TaskCompleteOverlay';

function RequireOnboarding({ children }: { children: ReactNode }) {
  const onboardingComplete = useUserStore((s) => s.onboardingComplete);
  if (!onboardingComplete) return <Navigate to="/onboarding/language" replace />;
  return <>{children}</>;
}

function App() {
  const language = useSettingsStore((s) => s.language);
  const theme = useSettingsStore((s) => s.theme);
  const reduceMotion = useSettingsStore((s) => s.reduceMotion);
  const onboardingComplete = useUserStore((s) => s.onboardingComplete);
  const t = (key: string, params?: Record<string, string | number>) => translate(language, key, params);
  const [brokenKeys] = useState(() => {
    const result = checkLocalDataIntegrity();
    return result.ok ? null : result.brokenKeys;
  });

  // 資料完整性檢查通過後才記錄目前的 schema 版本;新增欄位/新 store 不需要轉換既有資料,
  // 這裡單純作為「目前資料是在哪個 schema 版本下寫入」的紀錄,不做任何清除或覆寫既有 localStorage 的動作
  useEffect(() => {
    if (!brokenKeys) setSchemaVersion();
  }, [brokenKeys]);

  useEffect(() => {
    const root = document.documentElement;
    if (theme === 'system') root.removeAttribute('data-theme');
    else root.setAttribute('data-theme', theme);
  }, [theme]);

  useEffect(() => {
    document.documentElement.setAttribute('data-reduce-motion', String(reduceMotion));
  }, [reduceMotion]);

  useEffect(() => {
    document.documentElement.lang = language;
  }, [language]);

  // 挑戰 Day／狀態同步:App 啟動時同步一次,之後每次從背景回到前景(切回分頁/App)再同步一次。
  // syncChallengeDayWithToday 內部已經處理「沒有挑戰就不做事」與「結果沒變就不寫入」,這裡不需要額外判斷
  useEffect(() => {
    useChallengeStore.getState().syncChallengeDayWithToday();
    const onVisibilityChange = () => {
      if (document.visibilityState === 'visible') useChallengeStore.getState().syncChallengeDayWithToday();
    };
    document.addEventListener('visibilitychange', onVisibilityChange);
    return () => document.removeEventListener('visibilitychange', onVisibilityChange);
  }, []);

  if (brokenKeys) {
    return (
      <I18nContext.Provider value={{ lang: language, t }}>
        <DataIntegrityErrorPage brokenKeys={brokenKeys} />
      </I18nContext.Provider>
    );
  }

  return (
    <I18nContext.Provider value={{ lang: language, t }}>
      <Routes>
        <Route path="/" element={<Navigate to={onboardingComplete ? '/home' : '/onboarding/language'} replace />} />

        <Route path="/onboarding/language" element={<LanguagePage />} />
        <Route path="/onboarding/welcome" element={<WelcomePage />} />
        <Route path="/onboarding/age" element={<AgePage />} />
        <Route path="/onboarding/safety" element={<SafetyPage />} />
        <Route path="/onboarding/mode" element={<ModePage />} />
        <Route path="/onboarding/goal" element={<GoalPage />} />
        <Route path="/onboarding/body-data" element={<BodyDataPage />} />
        <Route path="/onboarding/target-weight" element={<TargetWeightPage />} />
        <Route path="/onboarding/duration" element={<DurationPage />} />
        <Route path="/onboarding/cat-style" element={<CatStylePage />} />
        <Route path="/onboarding/notifications" element={<NotificationsPage />} />
        <Route path="/onboarding/summary" element={<SummaryPage />} />

        <Route path="/home" element={<RequireOnboarding><HomePage /></RequireOnboarding>} />
        <Route path="/calendar" element={<RequireOnboarding><CalendarPage /></RequireOnboarding>} />
        <Route path="/calendar/:date" element={<RequireOnboarding><CalendarDetailPage /></RequireOnboarding>} />
        <Route path="/me" element={<RequireOnboarding><MePage /></RequireOnboarding>} />
        <Route path="/me/challenge/target-weight" element={<RequireOnboarding><EditTargetWeightPage /></RequireOnboarding>} />
        <Route path="/backup" element={<RequireOnboarding><BackupRestorePage /></RequireOnboarding>} />
        <Route path="/me/disclaimer" element={<RequireOnboarding><HealthDisclaimerPage /></RequireOnboarding>} />
        <Route path="/me/privacy" element={<RequireOnboarding><PrivacyPolicyPage /></RequireOnboarding>} />
        <Route path="/me/terms" element={<RequireOnboarding><TermsPage /></RequireOnboarding>} />

        <Route path="/insights" element={<RequireOnboarding><OverviewPage /></RequireOnboarding>} />
        <Route path="/insights/habits" element={<RequireOnboarding><HabitsPage /></RequireOnboarding>} />
        <Route path="/insights/body" element={<RequireOnboarding><BodyPage /></RequireOnboarding>} />
        <Route path="/insights/associations" element={<RequireOnboarding><AssociationsPage /></RequireOnboarding>} />
        <Route path="/insights/reports" element={<RequireOnboarding><ReportsPage /></RequireOnboarding>} />
        <Route path="/insights/reports/week/:weekKey" element={<RequireOnboarding><WeeklyReviewDetailPage /></RequireOnboarding>} />

        <Route path="/room" element={<RequireOnboarding><RoomPage /></RequireOnboarding>} />
        <Route path="/room/edit" element={<RequireOnboarding><RoomEditPage /></RequireOnboarding>} />
        <Route path="/room/inventory" element={<RequireOnboarding><InventoryPage /></RequireOnboarding>} />
        <Route path="/room/shop" element={<RequireOnboarding><ShopPage /></RequireOnboarding>} />
        <Route path="/room/cat" element={<RequireOnboarding><CatPage /></RequireOnboarding>} />
        <Route path="/room/achievements" element={<RequireOnboarding><AchievementsPage /></RequireOnboarding>} />
        <Route path="/room/memories" element={<RequireOnboarding><MemoriesPage /></RequireOnboarding>} />

        <Route path="/rest-day" element={<RequireOnboarding><RestDayPage /></RequireOnboarding>} />
        <Route path="/recovery-day" element={<RequireOnboarding><RecoveryDayPage /></RequireOnboarding>} />
        <Route path="/pause" element={<RequireOnboarding><PausePage /></RequireOnboarding>} />
        <Route path="/return" element={<RequireOnboarding><ReturnPage /></RequireOnboarding>} />
        <Route path="/weekly-review" element={<RequireOnboarding><WeeklyReviewPage /></RequireOnboarding>} />
        <Route path="/weekly-plan" element={<RequireOnboarding><WeeklyPlanPage /></RequireOnboarding>} />
        <Route path="/stage-complete" element={<RequireOnboarding><StageCompletePage /></RequireOnboarding>} />
        <Route path="/challenge-complete" element={<RequireOnboarding><ChallengeCompletePage /></RequireOnboarding>} />
        <Route path="/report/final" element={<RequireOnboarding><FinalReportPage /></RequireOnboarding>} />

        <Route path="/record/food" element={<RequireOnboarding><FoodRecordPage /></RequireOnboarding>} />
        <Route path="/record/water" element={<RequireOnboarding><WaterRecordPage /></RequireOnboarding>} />
        <Route path="/record/weight" element={<RequireOnboarding><WeightRecordPage /></RequireOnboarding>} />
        <Route path="/record/exercise" element={<RequireOnboarding><ExerciseRecordPage /></RequireOnboarding>} />
        <Route path="/record/sleep" element={<RequireOnboarding><SleepRecordPage /></RequireOnboarding>} />
        <Route path="/record/mood" element={<RequireOnboarding><MoodRecordPage /></RequireOnboarding>} />
        <Route path="/record/cycle" element={<RequireOnboarding><CycleRecordPage /></RequireOnboarding>} />
        <Route path="/record/craving" element={<RequireOnboarding><CravingRecordPage /></RequireOnboarding>} />
        <Route path="/record/measurement" element={<RequireOnboarding><MeasurementRecordPage /></RequireOnboarding>} />

        <Route path="*" element={<NotFoundPage />} />
      </Routes>
      {onboardingComplete && <TaskCompleteOverlay />}
    </I18nContext.Provider>
  );
}

export default App;
