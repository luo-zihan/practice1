import { useEffect, useState } from 'react';
import { useParams, useNavigate, useLocation } from 'react-router-dom';
import { AppScaffold, TopAppBar } from '../components/layout';
import { SecondaryButton } from '../components/buttons';
import { EmptyState, BottomSheet, SavedToast } from '../components/feedback';
import { CollapsibleSection } from '../components/cards';
import { DayRecordManager } from '../components/DayRecordManager';
import { useI18n } from '../i18n';
import { useTaskStore } from '../stores/taskStore';
import { useRecordStore } from '../stores/recordStore';
import { useChallengeStore } from '../stores/challengeStore';
import { findTemplate } from '../data/taskTemplates';
import { getDateEditState } from '../services/dateUtil';
import { challengeDayForDate } from '../services/challengeService';
import { computeDurationMinutes, splitDurationLabel } from '../utils/sleepInput';
import { useSavedToast } from '../hooks/useSavedToast';

const SLEEP_QUALITY_KEY: Record<1 | 2 | 3 | 4 | 5, string> = {
  1: 'record.sleep.quality.veryPoor',
  2: 'record.sleep.quality.poor',
  3: 'record.sleep.quality.fair',
  4: 'record.sleep.quality.good',
  5: 'record.sleep.quality.veryGood',
};

const RECORD_LINKS: { category: string; labelKey: string; route: string }[] = [
  { category: 'food', labelKey: 'calendar.dayDetail.food', route: '/record/food' },
  { category: 'water', labelKey: 'calendar.dayDetail.water', route: '/record/water' },
  { category: 'weight', labelKey: 'calendar.dayDetail.weight', route: '/record/weight' },
  { category: 'activity', labelKey: 'calendar.dayDetail.activity', route: '/record/exercise' },
  { category: 'sleep', labelKey: 'calendar.dayDetail.sleep', route: '/record/sleep' },
  { category: 'mood', labelKey: 'calendar.dayDetail.mood', route: '/record/mood' },
  { category: 'cycle', labelKey: 'calendar.dayDetail.cycle', route: '/record/cycle' },
  { category: 'craving', labelKey: 'record.craving.title', route: '/record/craving' },
  { category: 'measurement', labelKey: 'record.measurement.title', route: '/record/measurement' },
];

export default function CalendarDetailPage() {
  const { date = '' } = useParams();
  const navigate = useNavigate();
  const location = useLocation();
  const { t } = useI18n();
  const { toastMessage, showSaved } = useSavedToast();
  const [editHistoryOpen, setEditHistoryOpen] = useState(false);
  const challenge = useChallengeStore((s) => s.challenge);
  const dailyTasks = useTaskStore((s) => s.dailyTasks);
  const foodEntriesAll = useRecordStore((s) => s.foodEntries);
  const waterEntriesAll = useRecordStore((s) => s.waterEntries);
  const weightEntriesAll = useRecordStore((s) => s.weightEntries);
  const exerciseEntriesAll = useRecordStore((s) => s.exerciseEntries);
  const sleepEntriesAll = useRecordStore((s) => s.sleepEntries);
  const moodEntriesAll = useRecordStore((s) => s.moodEntries);
  const cycleEntriesAll = useRecordStore((s) => s.cycleEntries);
  const cravingEntriesAll = useRecordStore((s) => s.cravingEntries);
  const measurementEntriesAll = useRecordStore((s) => s.measurementEntries);

  // 過濾放在 render body(而非 selector 內)——selector 若每次都回傳新陣列,
  // 會讓 zustand 的 useSyncExternalStore 判斷「狀態一直在變」而觸發無限重render
  const tasks = dailyTasks[date] ?? [];
  const foodEntries = foodEntriesAll.filter((f) => f.date === date);
  const waterEntries = waterEntriesAll.filter((w) => w.date === date);
  const weightEntries = weightEntriesAll.filter((w) => w.date === date);
  const exerciseEntries = exerciseEntriesAll.filter((e) => e.date === date);
  const sleepEntries = sleepEntriesAll.filter((sl) => sl.date === date);
  const moodEntries = moodEntriesAll.filter((m) => m.date === date);
  const cycleEntries = cycleEntriesAll.filter((c) => c.startDate === date || c.endDate === date);
  const cravingEntries = cravingEntriesAll.filter((c) => c.date === date);
  const measurementEntries = measurementEntriesAll.filter((m) => m.date === date);

  const state = getDateEditState(date);
  const hasAnyData = tasks.length + foodEntries.length + waterEntries.length + weightEntries.length
    + exerciseEntries.length + sleepEntries.length + moodEntries.length + cycleEntries.length
    + cravingEntries.length + measurementEntries.length > 0;

  // 一律讀正規化過的 challenge.startDate(本地日期,YYYY-MM-DD),不再從 createdAt 推導
  const challengeDay = challengeDayForDate(challenge?.startDate, date);
  const showChallengeDay = challengeDay != null && challengeDay >= 1 && challengeDay <= (challenge?.durationDays ?? 0);

  // 從各紀錄頁「編輯歷史」入口編輯完成返回時顯示「已更新」提示,並用 replace 清掉這個
  // 一次性的 state,避免使用者按上一頁/下一頁或重新整理時被重複觸發(和首頁的 justSavedCategory 同一套做法)
  useEffect(() => {
    const navState = location.state as { justUpdatedCategory?: string } | null;
    if (navState?.justUpdatedCategory) {
      showSaved(t('calendar.dayDetail.updated'));
      navigate('.', { replace: true, state: {} });
    }
  }, [location.state, navigate, showSaved, t]);

  return (
    <AppScaffold>
      <TopAppBar title={t('calendar.dayDetail.title')} onBack={() => navigate('/calendar')} />
      <div className="stack">
        <div className="font-bold text-lg">{date}</div>
        {showChallengeDay && <div className="text-sm text-muted">{t('calendar.dayDetail.challengeDay', { day: challengeDay! })}</div>}

        {state === 'editable' && <div className="text-sm text-muted">{t('calendar.dayDetail.editableNotice')}</div>}
        {state === 'locked' && <div className="safety-alert"><div className="text-sm">{t('calendar.dayDetail.lockedNotice')}</div></div>}
        {state === 'future' && <div className="text-sm text-muted">{t('calendar.dayDetail.futureNotice')}</div>}

        {!hasAnyData && <EmptyState title={t('calendar.noData')} />}

        {tasks.length > 0 && (
          <CollapsibleSection title={t('calendar.dayDetail.tasks')} meta={<span className="text-xs text-muted">{tasks.length}</span>}>
            {tasks.map((tsk) => {
              const template = findTemplate(tsk.taskCode);
              return (
                <div key={tsk.id} className="row-between text-sm">
                  <span>{template ? t(template.titleKey) : tsk.taskCode}</span>
                  <span className="text-muted">{tsk.status === 'completed' ? t('common.done') : t('task.role.' + tsk.role)}</span>
                </div>
              );
            })}
          </CollapsibleSection>
        )}

        {foodEntries.length > 0 && (
          <CollapsibleSection title={t('calendar.dayDetail.food')} meta={<span className="text-xs text-muted">{foodEntries.length}</span>}>
            {foodEntries.map((f) => <div key={f.id} className="text-sm">{t(`record.meal.${f.mealType}`)} · {f.items.length}</div>)}
          </CollapsibleSection>
        )}
        {waterEntries.length > 0 && (
          <CollapsibleSection title={t('calendar.dayDetail.water')}>
            <div className="text-sm">{waterEntries.reduce((a, w) => a + w.amountMl, 0)} ml</div>
          </CollapsibleSection>
        )}
        {weightEntries.length > 0 && (
          <CollapsibleSection title={t('calendar.dayDetail.weight')} meta={<span className="text-xs text-muted">{weightEntries.length}</span>}>
            {weightEntries.map((w) => <div key={w.id} className="text-sm">{w.weightKg.toFixed(1)} kg</div>)}
          </CollapsibleSection>
        )}
        {exerciseEntries.length > 0 && (
          <CollapsibleSection title={t('calendar.dayDetail.activity')} meta={<span className="text-xs text-muted">{exerciseEntries.length}</span>}>
            {exerciseEntries.map((e) => (
              <div key={e.id} className="text-sm">
                {t(`record.exercise.type.${e.type}`)} · {e.minutes}{t('common.minutes')}
                {e.steps != null ? ` · ${e.steps} ${t('record.exercise.steps')}` : ''}
                {e.distanceKm != null ? ` · ${e.distanceKm} km` : ''}
                {e.note ? ` · ${e.note}` : ''}
              </div>
            ))}
          </CollapsibleSection>
        )}
        {sleepEntries.length > 0 && (
          <CollapsibleSection title={t('calendar.dayDetail.sleep')} meta={<span className="text-xs text-muted">{sleepEntries.length}</span>}>
            {sleepEntries.map((s) => {
              const mins = computeDurationMinutes(s.sleepAt, s.wakeAt);
              const label = mins != null ? splitDurationLabel(mins) : null;
              const sleepAtLocal = new Date(s.sleepAt);
              const wakeAtLocal = new Date(s.wakeAt);
              const pad = (n: number) => String(n).padStart(2, '0');
              const timeLabel = (d: Date) => `${pad(d.getHours())}:${pad(d.getMinutes())}`;
              return (
                <div key={s.id} className="text-sm">
                  {t(`record.sleep.type.${s.sleepType ?? 'main'}`)}
                  {' · '}{t('record.sleep.sleepAt')} {timeLabel(sleepAtLocal)} → {t('record.sleep.wakeAt')} {timeLabel(wakeAtLocal)}
                  {label ? ` · ${t('record.sleep.durationFormat', { hours: label.hours, minutes: label.minutes })}` : ''}
                  {s.quality != null ? ` · ${t(SLEEP_QUALITY_KEY[s.quality])}` : ''}
                  {s.awakenings != null ? ` · ${s.awakenings} ${t('record.sleep.awakenings')}` : ''}
                  {s.note ? ` · ${s.note}` : ''}
                </div>
              );
            })}
          </CollapsibleSection>
        )}
        {moodEntries.length > 0 && (
          <CollapsibleSection title={t('calendar.dayDetail.mood')} meta={<span className="text-xs text-muted">{moodEntries.length}</span>}>
            {moodEntries.map((m) => <div key={m.id} className="text-sm">{m.tags.map((tag) => t(`record.mood.${tag}`)).join(', ')}</div>)}
          </CollapsibleSection>
        )}
        {cycleEntries.length > 0 && (
          <CollapsibleSection title={t('calendar.dayDetail.cycle')} meta={<span className="text-xs text-muted">{cycleEntries.length}</span>}>
            {cycleEntries.map((c) => <div key={c.id} className="text-sm">{c.startDate} → {c.endDate ?? '…'}</div>)}
          </CollapsibleSection>
        )}
        {cravingEntries.length > 0 && (
          <CollapsibleSection title={t('record.craving.title')} meta={<span className="text-xs text-muted">{cravingEntries.length}</span>}>
            {cravingEntries.map((c) => <div key={c.id} className="text-sm">{c.intensity} · {t(`record.craving.trigger.${c.trigger}`)}</div>)}
          </CollapsibleSection>
        )}
        {measurementEntries.length > 0 && (
          <CollapsibleSection title={t('record.measurement.title')} meta={<span className="text-xs text-muted">{measurementEntries.length}</span>}>
            {measurementEntries.map((m) => <div key={m.id} className="text-sm">{m.waistCm}/{m.hipCm} cm</div>)}
          </CollapsibleSection>
        )}

        {state !== 'future' && (
          <>
            <div className="section-title">{t('calendar.dayDetail.addRecord')}</div>
            <div className="row wrap">
              {RECORD_LINKS.map((link) => (
                <SecondaryButton key={link.route} style={{ width: 'auto' }} onClick={() => navigate(`${link.route}?date=${date}`)}>
                  {t(link.labelKey)}
                </SecondaryButton>
              ))}
            </div>
          </>
        )}

        <SecondaryButton onClick={() => setEditHistoryOpen(true)}>{t('calendar.dayDetail.editHistory')}</SecondaryButton>
      </div>

      <BottomSheet open={editHistoryOpen} onClose={() => setEditHistoryOpen(false)} title={t('calendar.dayDetail.editHistory')}>
        <DayRecordManager date={date} />
      </BottomSheet>
      <SavedToast message={toastMessage} />
    </AppScaffold>
  );
}
