import { useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { AppScaffold, TopAppBar } from '../../components/layout';
import { PrimaryButton, SecondaryButton } from '../../components/buttons';
import { FormField, DateTimeField, SegmentedControl, TextInput } from '../../components/forms';
import { EmptyState, SavedToast, ConfirmDialog } from '../../components/feedback';
import { useI18n } from '../../i18n';
import { useRecordStore } from '../../stores/recordStore';
import { useRecalc } from '../../hooks/useRecalc';
import { useRecordDate } from '../../hooks/useRecordDate';
import { useSavedToast } from '../../hooks/useSavedToast';
import { addDays } from '../../services/dateUtil';
import { parseOptionalNonNegative } from '../../utils/activityInput';
import {
  computeDurationMinutes, findConflictingMainSleep, isDurationImplausible, splitDurationLabel, toDateTimeLocalString,
} from '../../utils/sleepInput';
import type { SleepEntry, SleepType } from '../../types';

const QUALITIES: (1 | 2 | 3 | 4 | 5)[] = [1, 2, 3, 4, 5];
const QUALITY_KEY: Record<1 | 2 | 3 | 4 | 5, string> = {
  1: 'record.sleep.quality.veryPoor',
  2: 'record.sleep.quality.poor',
  3: 'record.sleep.quality.fair',
  4: 'record.sleep.quality.good',
  5: 'record.sleep.quality.veryGood',
};
const SLEEP_TYPES: SleepType[] = ['main', 'nap'];

export default function SleepRecordPage() {
  const navigate = useNavigate();
  const { t } = useI18n();
  const { date, isLocked, isFuture } = useRecordDate();
  const recalc = useRecalc();
  const { toastMessage, showSaved } = useSavedToast();
  const [searchParams] = useSearchParams();
  // 只有從首頁快速紀錄進來時才在儲存後直接返回首頁;其他既有入口(日曆)都沒有帶這個參數,
  // 行為維持原樣,留在本頁繼續補其他睡眠紀錄
  const fromQuickRecord = searchParams.get('from') === 'home';
  // 從日曆日期詳情頁的「編輯歷史」進來時會帶這個既有紀錄的 id,直接沿用既有的 editingId 編輯機制
  // (見下方 startEdit/commitSave),不建立第二套表單或儲存邏輯
  const editId = searchParams.get('editId');
  const sleepEntries = useRecordStore((s) => s.sleepEntries);
  const addSleep = useRecordStore((s) => s.addSleep);
  const updateSleep = useRecordStore((s) => s.updateSleep);
  const removeSleep = useRecordStore((s) => s.removeSleep);

  const editingEntryFromUrl = editId ? sleepEntries.find((s) => s.id === editId) : undefined;

  const [sleepAt, setSleepAt] = useState(() => (editingEntryFromUrl ? toDateTimeLocalString(editingEntryFromUrl.sleepAt) : `${addDays(date, -1)}T23:00`));
  const [wakeAt, setWakeAt] = useState(() => (editingEntryFromUrl ? toDateTimeLocalString(editingEntryFromUrl.wakeAt) : `${date}T07:00`));
  const [sleepType, setSleepType] = useState<SleepType>(editingEntryFromUrl?.sleepType ?? 'main');
  const [quality, setQuality] = useState<1 | 2 | 3 | 4 | 5 | undefined>(editingEntryFromUrl?.quality);
  const [awakenings, setAwakenings] = useState(editingEntryFromUrl?.awakenings != null ? String(editingEntryFromUrl.awakenings) : '');
  const [note, setNote] = useState(editingEntryFromUrl?.note ?? '');
  const [editingId, setEditingId] = useState<string | null>(editingEntryFromUrl?.id ?? null);
  const [implausibleConfirmOpen, setImplausibleConfirmOpen] = useState(false);
  const [showDuplicatePrompt, setShowDuplicatePrompt] = useState(false);

  const todaysEntries = sleepEntries.filter((s) => s.date === date);
  const durationMinutes = computeDurationMinutes(sleepAt, wakeAt);
  const canSave = durationMinutes != null;
  const implausible = durationMinutes != null && isDurationImplausible(durationMinutes);
  const conflict = findConflictingMainSleep(sleepEntries, date, sleepType, editingId ?? undefined);

  const resetForm = () => {
    setSleepAt(`${addDays(date, -1)}T23:00`);
    setWakeAt(`${date}T07:00`);
    setSleepType('main');
    setQuality(undefined);
    setAwakenings('');
    setNote('');
    setEditingId(null);
  };

  const startEdit = (entry: SleepEntry) => {
    setEditingId(entry.id);
    setSleepAt(toDateTimeLocalString(entry.sleepAt));
    setWakeAt(toDateTimeLocalString(entry.wakeAt));
    setSleepType(entry.sleepType ?? 'main');
    setQuality(entry.quality);
    setAwakenings(entry.awakenings != null ? String(entry.awakenings) : '');
    setNote(entry.note ?? '');
    setShowDuplicatePrompt(false);
    setImplausibleConfirmOpen(false);
  };

  const buildPayload = (type: SleepType) => ({
    date,
    sleepAt: new Date(sleepAt).toISOString(),
    wakeAt: new Date(wakeAt).toISOString(),
    sleepType: type,
    quality,
    awakenings: parseOptionalNonNegative(awakenings),
    note: note.trim() || undefined,
  });

  const afterCommit = () => {
    if (!isLocked) recalc(date);
    setImplausibleConfirmOpen(false);
    setShowDuplicatePrompt(false);
    if (fromQuickRecord) {
      navigate('/home', { state: { justSavedCategory: 'sleep' } });
      return;
    }
    // 從日曆「編輯歷史」進來的編輯,完成後固定返回原本的日期詳情頁,不留在本頁
    if (editId) {
      navigate(`/calendar/${date}`, { state: { justUpdatedCategory: 'sleep' } });
      return;
    }
    showSaved(t('common.savedToDate', { date }));
    resetForm();
  };

  const commitSave = () => {
    if (editingId) {
      updateSleep(editingId, buildPayload(sleepType));
    } else {
      addSleep(buildPayload(sleepType));
    }
    afterCommit();
  };

  const commitAsNap = () => {
    addSleep(buildPayload('nap'));
    afterCommit();
  };

  const commitUpdateExisting = () => {
    if (!conflict) return;
    updateSleep(conflict.id, buildPayload('main'));
    afterCommit();
  };

  const attemptSave = () => {
    if (!canSave) return;
    if (implausible) {
      setImplausibleConfirmOpen(true);
      return;
    }
    if (conflict) {
      setShowDuplicatePrompt(true);
      return;
    }
    commitSave();
  };

  const confirmImplausibleThenContinue = () => {
    setImplausibleConfirmOpen(false);
    if (conflict) {
      setShowDuplicatePrompt(true);
    } else {
      commitSave();
    }
  };

  const handleRemove = (id: string) => {
    removeSleep(id);
    if (editingId === id) resetForm();
    if (!isLocked) recalc(date);
  };

  const durationLabel = durationMinutes != null ? splitDurationLabel(durationMinutes) : null;

  return (
    <AppScaffold>
      <TopAppBar title={t('record.sleep.title')} onBack={() => navigate(`/calendar/${date}`)} />
      <div className="stack">
        {isFuture ? (
          <EmptyState icon="🗓️" title={t('calendar.dayDetail.futureNotice')} />
        ) : (
          <>
            {isLocked && <div className="safety-alert"><div className="text-sm">{t('calendar.dayDetail.lockedNotice')}</div></div>}

            <FormField label={t('record.sleep.type')}>
              <SegmentedControl
                ariaLabel={t('record.sleep.type')}
                value={sleepType}
                onChange={setSleepType}
                options={SLEEP_TYPES.map((v) => ({ value: v, label: t(`record.sleep.type.${v}`) }))}
              />
            </FormField>
            <FormField label={t('record.sleep.sleepAt')}>
              <DateTimeField value={sleepAt} onChange={setSleepAt} />
            </FormField>
            <FormField label={t('record.sleep.wakeAt')}>
              <DateTimeField value={wakeAt} onChange={setWakeAt} />
            </FormField>
            {durationLabel ? (
              <div className="text-sm text-muted">
                {t('record.sleep.duration')}: {t('record.sleep.durationFormat', { hours: durationLabel.hours, minutes: durationLabel.minutes })}
              </div>
            ) : (
              <div className="text-sm text-muted">{t('record.sleep.invalidTime')}</div>
            )}
            <FormField label={`${t('record.sleep.quality')} ${t('common.optional')}`}>
              <div className="row wrap">
                {QUALITIES.map((q) => (
                  <SecondaryButton
                    key={q}
                    onClick={() => setQuality(quality === q ? undefined : q)}
                    style={quality === q ? { outline: '2px solid var(--color-primary)', width: 'auto' } : { width: 'auto' }}
                  >
                    {t(QUALITY_KEY[q])}
                  </SecondaryButton>
                ))}
              </div>
            </FormField>
            <FormField label={`${t('record.sleep.awakenings')} ${t('common.optional')}`}>
              <TextInput type="number" inputMode="numeric" min={0} value={awakenings} onChange={(e) => setAwakenings(e.target.value)} />
            </FormField>
            <FormField label={t('common.note')}>
              <TextInput value={note} onChange={(e) => setNote(e.target.value)} />
            </FormField>

            {showDuplicatePrompt && conflict ? (
              <div className="safety-alert stack">
                <div className="font-bold text-sm">{t('record.sleep.duplicateMainTitle')}</div>
                <div className="text-xs text-muted">{t('record.sleep.duplicateMainBody')}</div>
                <SecondaryButton onClick={commitUpdateExisting}>{t('record.sleep.duplicateMainUpdateExisting')}</SecondaryButton>
                <SecondaryButton onClick={commitAsNap}>{t('record.sleep.duplicateMainSaveAsNap')}</SecondaryButton>
                <SecondaryButton onClick={() => setShowDuplicatePrompt(false)}>{t('common.cancel')}</SecondaryButton>
              </div>
            ) : (
              <>
                <PrimaryButton onClick={attemptSave} disabled={!canSave}>{t('common.save')}</PrimaryButton>
                {editingId && <SecondaryButton onClick={resetForm}>{t('common.cancel')}</SecondaryButton>}
              </>
            )}

            <div className="section-title">{t('home.summary.title')}</div>
            {todaysEntries.length === 0 ? (
              <div className="text-sm text-muted">{t('calendar.noData')}</div>
            ) : (
              <div className="stack">
                {todaysEntries.map((s) => {
                  const mins = computeDurationMinutes(s.sleepAt, s.wakeAt);
                  const label = mins != null ? splitDurationLabel(mins) : null;
                  return (
                    <div key={s.id} className="row-between text-sm">
                      <span>
                        {t(`record.sleep.type.${s.sleepType ?? 'main'}`)}
                        {label ? ` · ${t('record.sleep.durationFormat', { hours: label.hours, minutes: label.minutes })}` : ''}
                        {s.quality != null ? ` · ${t(QUALITY_KEY[s.quality])}` : ''}
                      </span>
                      <span className="row" style={{ gap: 4 }}>
                        <button type="button" className="icon-btn" aria-label={t('common.edit')} onClick={() => startEdit(s)}>✎</button>
                        <button type="button" className="icon-btn" aria-label={t('common.delete')} onClick={() => handleRemove(s.id)}>✕</button>
                      </span>
                    </div>
                  );
                })}
              </div>
            )}
          </>
        )}
      </div>

      <ConfirmDialog
        open={implausibleConfirmOpen}
        title={t('record.sleep.implausibleTitle')}
        body={t('record.sleep.implausibleBody')}
        confirmLabel={t('record.sleep.implausibleConfirm')}
        cancelLabel={t('common.edit')}
        onConfirm={confirmImplausibleThenContinue}
        onCancel={() => setImplausibleConfirmOpen(false)}
      />

      <SavedToast message={toastMessage} />
    </AppScaffold>
  );
}
