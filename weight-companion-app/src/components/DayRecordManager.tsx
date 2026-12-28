import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { EmptyState, ConfirmDialog, SavedToast } from './feedback';
import { useI18n } from '../i18n';
import { useRecordStore } from '../stores/recordStore';
import { useSettingsStore } from '../stores/settingsStore';
import { useRecalc } from '../hooks/useRecalc';
import { useSavedToast } from '../hooks/useSavedToast';
import { getDateEditState } from '../services/dateUtil';
import { buildDayRecordRows, type ManagedCategory, type ManagedRow } from '../utils/dayRecordRows';

interface PendingDelete {
  category: ManagedCategory;
  id: string;
  summary: string;
}

/**
 * 日曆日期詳情頁「編輯歷史」的實際內容:列出當天飲食/喝水/體重/活動/睡眠所有可管理紀錄
 * (資料組裝邏輯見 utils/dayRecordRows.ts)。編輯一律導去對應的既有紀錄頁(帶 date + editId),
 * 不建立第二套表單;刪除直接在這裡用既有 store 的 removeX(id) + useRecalc,
 * 和各紀錄頁自己的刪除呼叫同一套邏輯,不建立第二套儲存/計算邏輯。
 */
export function DayRecordManager({ date }: { date: string }) {
  const navigate = useNavigate();
  const { t } = useI18n();
  const recalc = useRecalc();
  const { toastMessage, showSaved } = useSavedToast();
  const unitWeight = useSettingsStore((s) => s.unitWeight);

  const foodEntries = useRecordStore((s) => s.foodEntries);
  const waterEntries = useRecordStore((s) => s.waterEntries);
  const weightEntries = useRecordStore((s) => s.weightEntries);
  const exerciseEntries = useRecordStore((s) => s.exerciseEntries);
  const sleepEntries = useRecordStore((s) => s.sleepEntries);
  const removeFood = useRecordStore((s) => s.removeFood);
  const removeWater = useRecordStore((s) => s.removeWater);
  const removeWeight = useRecordStore((s) => s.removeWeight);
  const removeExercise = useRecordStore((s) => s.removeExercise);
  const removeSleep = useRecordStore((s) => s.removeSleep);

  const [pendingDelete, setPendingDelete] = useState<PendingDelete | null>(null);

  const isLocked = getDateEditState(date) === 'locked';
  const rows = buildDayRecordRows(date, { foodEntries, waterEntries, weightEntries, exerciseEntries, sleepEntries }, t, unitWeight);

  const requestDelete = (row: ManagedRow) => {
    setPendingDelete({ category: row.category, id: row.id, summary: `${row.categoryLabel} · ${row.summary}` });
  };

  const confirmDelete = () => {
    if (!pendingDelete) return;
    const { category, id } = pendingDelete;
    if (category === 'food') removeFood(id);
    else if (category === 'water') removeWater(id);
    else if (category === 'weight') removeWeight(id);
    else if (category === 'activity') removeExercise(id);
    else if (category === 'sleep') removeSleep(id);
    if (!isLocked) recalc(date);
    setPendingDelete(null);
    showSaved(t('calendar.dayDetail.deleted'));
  };

  if (rows.length === 0) {
    return <EmptyState title={t('calendar.dayDetail.editHistory.empty')} />;
  }

  return (
    <div className="stack">
      {rows.map((row) => (
        <div key={`${row.category}_${row.id}`} className="card row-between">
          <span className="grow text-sm">
            <span className="font-bold">{row.categoryLabel}</span>
            {' · '}
            {row.summary}
          </span>
          <span className="row" style={{ gap: 4, flexShrink: 0 }}>
            {row.editRoute && (
              <button
                type="button"
                className="icon-btn"
                aria-label={t('calendar.dayDetail.editRecordAria', { type: row.categoryLabel })}
                onClick={() => navigate(row.editRoute!)}
              >
                ✎
              </button>
            )}
            <button
              type="button"
              className="icon-btn"
              aria-label={t('calendar.dayDetail.deleteRecordAria', { type: row.categoryLabel })}
              onClick={() => requestDelete(row)}
            >
              ✕
            </button>
          </span>
        </div>
      ))}

      <ConfirmDialog
        open={pendingDelete != null}
        title={t('calendar.dayDetail.deleteConfirm.title')}
        body={pendingDelete ? t('calendar.dayDetail.deleteConfirm.body', { summary: pendingDelete.summary }) : undefined}
        confirmLabel={t('common.delete')}
        cancelLabel={t('common.cancel')}
        danger
        onConfirm={confirmDelete}
        onCancel={() => setPendingDelete(null)}
      />
      <SavedToast message={toastMessage} />
    </div>
  );
}
