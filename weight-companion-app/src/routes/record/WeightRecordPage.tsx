import { useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { AppScaffold, TopAppBar } from '../../components/layout';
import { PrimaryButton, SecondaryButton } from '../../components/buttons';
import { FormField, TextInput, WeightField, SegmentedControl } from '../../components/forms';
import { EmptyState, SavedToast } from '../../components/feedback';
import { BmiSummary } from '../../components/cards';
import { useI18n } from '../../i18n';
import { useRecordStore } from '../../stores/recordStore';
import { useSettingsStore } from '../../stores/settingsStore';
import { useUserStore } from '../../stores/userStore';
import { useRecalc } from '../../hooks/useRecalc';
import { useRecordDate } from '../../hooks/useRecordDate';
import { useSavedToast } from '../../hooks/useSavedToast';
import { formatLocalTimeInputValue } from '../../services/dateUtil';
import { calculateBMI } from '../../utils/bmi';
import type { WeightMeasureContext } from '../../types';

const CONTEXTS: WeightMeasureContext[] = ['morning', 'afterMeal', 'beforeSleep', 'other'];
const KG_PER_LB = 0.45359237;
const OUTLIER_THRESHOLD_KG = 3;

const kgToDisplay = (kg: number, unit: 'kg' | 'lb') => (unit === 'lb' ? kg / KG_PER_LB : kg);

export default function WeightRecordPage() {
  const navigate = useNavigate();
  const { t } = useI18n();
  const { date, isLocked, isFuture } = useRecordDate();
  const [searchParams] = useSearchParams();
  // 只有從首頁快速紀錄進來時才在儲存後直接返回首頁;其他既有入口(我的／日曆/任務卡)
  // 都沒有帶這個參數,行為維持原樣,留在本頁繼續看/補其他紀錄
  const fromQuickRecord = searchParams.get('from') === 'home';
  // 從日曆日期詳情頁的「編輯歷史」進來時會帶這個既有紀錄的 id,用來把表單切換成編輯模式,
  // 儲存時改呼叫 updateWeight 而非 addWeight,不把編輯誤判為新增
  const editId = searchParams.get('editId');
  const recalc = useRecalc();
  const { toastMessage, showSaved } = useSavedToast();
  const weightEntries = useRecordStore((s) => s.weightEntries);
  const addWeight = useRecordStore((s) => s.addWeight);
  const updateWeight = useRecordStore((s) => s.updateWeight);
  const removeWeight = useRecordStore((s) => s.removeWeight);
  const unitWeight = useSettingsStore((s) => s.unitWeight);
  const setUnitWeight = useSettingsStore((s) => s.setUnitWeight);
  const heightCm = useUserStore((s) => s.heightCm);

  const editingEntry = editId ? weightEntries.find((w) => w.id === editId) : undefined;

  const [weightKg, setWeightKg] = useState<number | undefined>(() => editingEntry?.weightKg);
  // WeightField 只在掛載時用 initialKg 決定顯示文字,save()/編輯離群值這類「從外部改寫數值」的動作
  // 需要靠改變 key 強制重新掛載,才能讓欄位文字同步更新(和單位切換共用同一顆 key)
  const [fieldResetTick, setFieldResetTick] = useState(0);
  const [time, setTime] = useState(() => editingEntry?.time ?? formatLocalTimeInputValue());
  const [context, setContext] = useState<WeightMeasureContext>(editingEntry?.context ?? 'morning');
  const [pendingOutlierId, setPendingOutlierId] = useState<string | null>(null);

  const sorted = [...weightEntries].sort((a, b) => (a.date + a.time).localeCompare(b.date + b.time));
  const lastEntry = sorted[sorted.length - 1];
  const todaysEntries = weightEntries.filter((w) => w.date === date);

  const diffKg = lastEntry && weightKg != null ? weightKg - lastEntry.weightKg : null;
  const referenceWeightKg = weightKg ?? lastEntry?.weightKg;
  const bmi = calculateBMI(referenceWeightKg, heightCm);

  const save = () => {
    if (!weightKg) return;
    if (editingEntry) {
      // 編輯既有紀錄:直接更新,不比對離群值(離群值確認只針對新增當下的判斷),
      // 完成後固定返回原本的日期詳情頁,不回首頁、不留在本頁
      updateWeight(editingEntry.id, { weightKg, time, context });
      if (!isLocked) recalc(date);
      navigate(`/calendar/${date}`, { state: { justUpdatedCategory: 'weight' } });
      return;
    }
    const isOutlier = lastEntry != null && Math.abs(weightKg - lastEntry.weightKg) > OUTLIER_THRESHOLD_KG;
    const entry = addWeight({ date, time, weightKg, context, isOutlierConfirmed: !isOutlier });
    if (isOutlier) {
      setPendingOutlierId(entry.id);
      return;
    }
    if (!isLocked) recalc(date);
    if (fromQuickRecord) {
      navigate('/home', { state: { justSavedCategory: 'weight' } });
      return;
    }
    showSaved(t('common.savedToDate', { date }));
    setWeightKg(undefined);
    setFieldResetTick((n) => n + 1);
  };

  const resolveOutlier = (action: 'keep' | 'exclude' | 'edit' | 'delete') => {
    if (!pendingOutlierId) return;
    if (action === 'keep') {
      updateWeight(pendingOutlierId, { isOutlierConfirmed: true });
      if (!isLocked) recalc(date);
    } else if (action === 'exclude') {
      updateWeight(pendingOutlierId, { isOutlierConfirmed: true, excludedFromTrend: true });
      if (!isLocked) recalc(date);
    } else if (action === 'edit') {
      const entry = weightEntries.find((w) => w.id === pendingOutlierId);
      if (entry) {
        setWeightKg(entry.weightKg);
        setFieldResetTick((n) => n + 1);
      }
      removeWeight(pendingOutlierId);
    } else if (action === 'delete') {
      removeWeight(pendingOutlierId);
      if (!isLocked) recalc(date);
    }
    setPendingOutlierId(null);
    // 「編輯」要留在本頁讓使用者修正數值,其餘結果(保留/排除/刪除)都代表這次快速紀錄已處理完畢
    if (fromQuickRecord && action !== 'edit') navigate('/home', { state: { justSavedCategory: 'weight' } });
  };

  const handleRemove = (id: string) => {
    removeWeight(id);
    if (!isLocked) recalc(date);
  };

  return (
    <AppScaffold>
      <TopAppBar title={t('record.weight.title')} onBack={() => navigate(`/calendar/${date}`)} />
      <div className="stack">
        {isFuture ? (
          <EmptyState icon="🗓️" title={t('calendar.dayDetail.futureNotice')} />
        ) : (
          <>
            {isLocked && <div className="safety-alert"><div className="text-sm">{t('calendar.dayDetail.lockedNotice')}</div></div>}

            <FormField label={t('me.unit')}>
              <SegmentedControl
                ariaLabel={t('me.unit')}
                value={unitWeight}
                onChange={setUnitWeight}
                options={[{ value: 'kg', label: 'kg' }, { value: 'lb', label: 'lb' }]}
              />
            </FormField>

            {pendingOutlierId ? (
              <div className="safety-alert stack">
                <div className="text-sm font-bold">{t('record.weight.outlierTitle')}</div>
                <SecondaryButton onClick={() => resolveOutlier('keep')}>{t('record.weight.outlier.keepInTrend')}</SecondaryButton>
                <SecondaryButton onClick={() => resolveOutlier('exclude')}>{t('record.weight.outlier.excludeFromTrend')}</SecondaryButton>
                <SecondaryButton onClick={() => resolveOutlier('edit')}>{t('record.weight.outlier.edit')}</SecondaryButton>
                <SecondaryButton onClick={() => resolveOutlier('delete')}>{t('record.weight.outlier.delete')}</SecondaryButton>
              </div>
            ) : (
              <>
                <FormField label={`${t('record.weight.value')} (${unitWeight})`}>
                  <WeightField key={`${unitWeight}-${fieldResetTick}`} initialKg={weightKg} unit={unitWeight} onChangeKg={setWeightKg} />
                </FormField>
                {diffKg != null && (
                  <div className="text-sm text-muted">
                    {t('record.weight.diffFromLast')}: {diffKg >= 0 ? '+' : ''}{kgToDisplay(diffKg, unitWeight).toFixed(1)} {unitWeight}
                  </div>
                )}
                <FormField label={t('record.weight.dateTime')}>
                  <TextInput type="time" value={time} onChange={(e) => setTime(e.target.value)} />
                </FormField>
                <FormField label={t('record.weight.context')}>
                  <SegmentedControl
                    ariaLabel={t('record.weight.context')}
                    value={context}
                    onChange={setContext}
                    options={CONTEXTS.map((c) => ({ value: c, label: t(`record.weight.context.${c}`) }))}
                  />
                </FormField>
                <PrimaryButton onClick={save} disabled={!weightKg}>{t('common.save')}</PrimaryButton>
                <BmiSummary bmi={bmi} heightCm={heightCm} weightKg={referenceWeightKg} />
              </>
            )}

            <div className="section-title">{t('home.summary.title')}</div>
            {todaysEntries.length === 0 ? (
              <div className="text-sm text-muted">{t('calendar.noData')}</div>
            ) : (
              <div className="stack">
                {todaysEntries.map((w) => (
                  <div key={w.id} className="row-between text-sm">
                    <span>{kgToDisplay(w.weightKg, unitWeight).toFixed(1)} {unitWeight} · {t(`record.weight.context.${w.context}`)}{w.excludedFromTrend ? ` (${t('record.weight.outlier.excludeFromTrend')})` : ''}</span>
                    <button type="button" className="icon-btn" aria-label={t('common.delete')} onClick={() => handleRemove(w.id)}>✕</button>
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
