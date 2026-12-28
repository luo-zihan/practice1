import { useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { AppScaffold, TopAppBar } from '../../components/layout';
import { PrimaryButton, SecondaryButton } from '../../components/buttons';
import { FormField, TextInput, SegmentedControl } from '../../components/forms';
import { EmptyState, SafetyAlert, SavedToast } from '../../components/feedback';
import { useI18n } from '../../i18n';
import { useRecordStore, DANGEROUS_EXERCISE_DISCOMFORT } from '../../stores/recordStore';
import { useRecalc } from '../../hooks/useRecalc';
import { useRecordDate } from '../../hooks/useRecordDate';
import { useSavedToast } from '../../hooks/useSavedToast';
import { isValidMinutes, parseOptionalNonNegative } from '../../utils/activityInput';
import type { ExerciseDiscomfort, ExerciseType } from '../../types';

const TYPES: ExerciseType[] = ['walk', 'run', 'homeWorkout', 'strength', 'stretch', 'yoga', 'cycle', 'work', 'other'];
const INTENSITIES: ('low' | 'medium' | 'high')[] = ['low', 'medium', 'high'];
const DISCOMFORTS: ExerciseDiscomfort[] = ['none', 'mildSoreness', 'jointDiscomfort', 'dizziness', 'chestPain', 'breathingDifficulty', 'other'];
const FEELINGS: (1 | 2 | 3 | 4 | 5)[] = [1, 2, 3, 4, 5];

export default function ExerciseRecordPage() {
  const navigate = useNavigate();
  const { t } = useI18n();
  const { date, isLocked, isFuture } = useRecordDate();
  const recalc = useRecalc();
  const { toastMessage, showSaved } = useSavedToast();
  const [searchParams] = useSearchParams();
  // 只有從首頁快速紀錄進來時才在儲存後直接返回首頁;其他既有入口(日曆/任務卡)
  // 都沒有帶這個參數,行為維持原樣,留在本頁繼續補其他活動
  const fromQuickRecord = searchParams.get('from') === 'home';
  // 從日曆日期詳情頁的「編輯歷史」進來時會帶這個既有紀錄的 id,把表單切換成編輯模式,
  // 儲存時改呼叫 updateExercise 而非 addExercise,不建立第二套儲存邏輯
  const editId = searchParams.get('editId');
  const exerciseEntries = useRecordStore((s) => s.exerciseEntries);
  const addExercise = useRecordStore((s) => s.addExercise);
  const updateExercise = useRecordStore((s) => s.updateExercise);
  const removeExercise = useRecordStore((s) => s.removeExercise);

  const editingEntry = editId ? exerciseEntries.find((e) => e.id === editId) : undefined;

  const [type, setType] = useState<ExerciseType>(editingEntry?.type ?? 'walk');
  const [minutes, setMinutes] = useState(editingEntry ? String(editingEntry.minutes) : '20');
  const [intensity, setIntensity] = useState<'low' | 'medium' | 'high'>(editingEntry?.intensity ?? 'medium');
  const [feeling, setFeeling] = useState<1 | 2 | 3 | 4 | 5>(editingEntry?.feeling ?? 3);
  const [discomfort, setDiscomfort] = useState<ExerciseDiscomfort>(editingEntry?.discomfort ?? 'none');
  const [steps, setSteps] = useState(editingEntry?.steps != null ? String(editingEntry.steps) : '');
  const [distance, setDistance] = useState(editingEntry?.distanceKm != null ? String(editingEntry.distanceKm) : '');
  const [calories, setCalories] = useState(editingEntry?.calories != null ? String(editingEntry.calories) : '');
  const [note, setNote] = useState(editingEntry?.note ?? '');

  const isDangerous = (DANGEROUS_EXERCISE_DISCOMFORT as readonly string[]).includes(discomfort);
  const todaysEntries = exerciseEntries.filter((e) => e.date === date);
  const canSave = isValidMinutes(minutes);

  const save = () => {
    if (!canSave) return;
    const payload = {
      date,
      type,
      minutes: Number(minutes),
      intensity,
      feeling,
      discomfort,
      steps: parseOptionalNonNegative(steps),
      distanceKm: parseOptionalNonNegative(distance),
      calories: parseOptionalNonNegative(calories),
      note: note.trim() || undefined,
    };
    if (editingEntry) {
      // 編輯既有紀錄:直接更新,完成後固定返回原本的日期詳情頁,不回首頁、不留在本頁
      updateExercise(editingEntry.id, payload);
      if (!isLocked) recalc(date);
      navigate(`/calendar/${date}`, { state: { justUpdatedCategory: 'activity' } });
      return;
    }
    addExercise(payload);
    if (!isLocked) recalc(date);
    if (fromQuickRecord) {
      navigate('/home', { state: { justSavedCategory: 'activity' } });
      return;
    }
    showSaved(t('common.savedToDate', { date }));
    setMinutes('20');
    setDiscomfort('none');
    setSteps('');
    setDistance('');
    setCalories('');
    setNote('');
  };

  const goToRecoveryDay = () => navigate('/recovery-day');

  const handleRemove = (id: string) => {
    removeExercise(id);
    if (!isLocked) recalc(date);
  };

  return (
    <AppScaffold>
      <TopAppBar title={t('record.exercise.title')} onBack={() => navigate(`/calendar/${date}`)} />
      <div className="stack">
        {isFuture ? (
          <EmptyState icon="🗓️" title={t('calendar.dayDetail.futureNotice')} />
        ) : (
          <>
            {isLocked && <div className="safety-alert"><div className="text-sm">{t('calendar.dayDetail.lockedNotice')}</div></div>}

            <FormField label={t('record.exercise.type')}>
              <SegmentedControl ariaLabel={t('record.exercise.type')} value={type} onChange={setType} options={TYPES.map((v) => ({ value: v, label: t(`record.exercise.type.${v}`) }))} />
            </FormField>
            <FormField label={t('record.exercise.minutes')}>
              <TextInput type="number" inputMode="numeric" min={1} value={minutes} onChange={(e) => setMinutes(e.target.value)} />
            </FormField>
            <FormField label={t('record.exercise.intensity')}>
              <SegmentedControl ariaLabel={t('record.exercise.intensity')} value={intensity} onChange={setIntensity} options={INTENSITIES.map((v) => ({ value: v, label: t(`record.exercise.intensity.${v}`) }))} />
            </FormField>
            <FormField label={t('record.exercise.feeling')}>
              <div className="row">
                {FEELINGS.map((f) => (
                  <SecondaryButton key={f} onClick={() => setFeeling(f)} style={feeling === f ? { outline: '2px solid var(--color-primary)', width: 'auto' } : { width: 'auto' }}>{f}</SecondaryButton>
                ))}
              </div>
            </FormField>
            <FormField label={t('record.exercise.discomfort')}>
              <SegmentedControl ariaLabel={t('record.exercise.discomfort')} value={discomfort} onChange={setDiscomfort} options={DISCOMFORTS.map((v) => ({ value: v, label: t(`record.exercise.discomfort.${v}`) }))} />
            </FormField>
            <FormField label={`${t('record.exercise.steps')} ${t('common.optional')}`}>
              <TextInput type="number" inputMode="numeric" min={0} value={steps} onChange={(e) => setSteps(e.target.value)} />
            </FormField>
            <FormField label={`${t('record.exercise.distance')} (km) ${t('common.optional')}`}>
              <TextInput type="number" inputMode="decimal" min={0} value={distance} onChange={(e) => setDistance(e.target.value)} />
            </FormField>
            <FormField label={`${t('record.exercise.calories')} ${t('common.optional')}`}>
              <TextInput type="number" inputMode="numeric" min={0} value={calories} onChange={(e) => setCalories(e.target.value)} />
            </FormField>
            <FormField label={t('common.note')}>
              <TextInput value={note} onChange={(e) => setNote(e.target.value)} />
            </FormField>

            {isDangerous ? (
              <SafetyAlert
                title={t('record.exercise.discomfort')}
                body={t('record.exercise.safetyAlert')}
                actions={(
                  <div className="stack">
                    <SecondaryButton onClick={save}>{t('record.exercise.safetyAlert.stop')}</SecondaryButton>
                    <PrimaryButton onClick={goToRecoveryDay}>{t('record.exercise.safetyAlert.recoveryDay')}</PrimaryButton>
                  </div>
                )}
              />
            ) : (
              <PrimaryButton onClick={save} disabled={!canSave}>{t('common.save')}</PrimaryButton>
            )}

            <div className="section-title">{t('home.summary.title')}</div>
            {todaysEntries.length === 0 ? (
              <div className="text-sm text-muted">{t('calendar.noData')}</div>
            ) : (
              <div className="stack">
                {todaysEntries.map((e) => (
                  <div key={e.id} className="row-between text-sm">
                    <span>
                      {t(`record.exercise.type.${e.type}`)} · {e.minutes}{t('common.minutes')}
                      {e.steps != null ? ` · ${e.steps} ${t('record.exercise.steps')}` : ''}
                      {e.distanceKm != null ? ` · ${e.distanceKm} km` : ''}
                      {e.calories != null ? ` · ${e.calories} kcal` : ''}
                      {e.note ? ` · ${e.note}` : ''}
                      {(DANGEROUS_EXERCISE_DISCOMFORT as readonly string[]).includes(e.discomfort) ? ` ⚠ ${t(`record.exercise.discomfort.${e.discomfort}`)}` : ''}
                    </span>
                    <button type="button" className="icon-btn" aria-label={t('common.delete')} onClick={() => handleRemove(e.id)}>✕</button>
                  </div>
                ))}
              </div>
            )}
          </>
        )}
      </div>
      <SavedToast message={toastMessage} />
    </AppScaffold>
  );
}
