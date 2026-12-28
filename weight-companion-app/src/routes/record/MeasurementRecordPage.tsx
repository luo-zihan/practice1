import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { AppScaffold, TopAppBar } from '../../components/layout';
import { PrimaryButton } from '../../components/buttons';
import { FormField, TextInput } from '../../components/forms';
import { EmptyState, SavedToast } from '../../components/feedback';
import { useI18n } from '../../i18n';
import { useRecordStore } from '../../stores/recordStore';
import { useRecalc } from '../../hooks/useRecalc';
import { useRecordDate } from '../../hooks/useRecordDate';
import { useSavedToast } from '../../hooks/useSavedToast';
import { formatLocalTimeInputValue } from '../../services/dateUtil';

export default function MeasurementRecordPage() {
  const navigate = useNavigate();
  const { t } = useI18n();
  const { date, isLocked, isFuture } = useRecordDate();
  const recalc = useRecalc();
  const { toastMessage, showSaved } = useSavedToast();
  const measurementEntries = useRecordStore((s) => s.measurementEntries);
  const addMeasurement = useRecordStore((s) => s.addMeasurement);
  const removeMeasurement = useRecordStore((s) => s.removeMeasurement);

  const [waist, setWaist] = useState('');
  const [hip, setHip] = useState('');
  const [bodyFat, setBodyFat] = useState('');
  const [note, setNote] = useState('');
  const [time, setTime] = useState(() => formatLocalTimeInputValue());

  const todaysEntries = measurementEntries.filter((m) => m.date === date);
  const canSave = Number(waist) > 0 && Number(hip) > 0;

  const save = () => {
    if (!canSave) return;
    addMeasurement({
      date, time, waistCm: Number(waist), hipCm: Number(hip),
      bodyFatPct: bodyFat ? Number(bodyFat) : undefined, note: note || undefined,
    });
    if (!isLocked) recalc(date);
    showSaved(t('common.savedToDate', { date }));
    setWaist('');
    setHip('');
    setBodyFat('');
    setNote('');
  };

  const handleRemove = (id: string) => {
    removeMeasurement(id);
    if (!isLocked) recalc(date);
  };

  return (
    <AppScaffold>
      <TopAppBar title={t('record.measurement.title')} onBack={() => navigate(`/calendar/${date}`)} />
      <div className="stack">
        {isFuture ? (
          <EmptyState icon="🗓️" title={t('calendar.dayDetail.futureNotice')} />
        ) : (
          <>
            {isLocked && <div className="safety-alert"><div className="text-sm">{t('calendar.dayDetail.lockedNotice')}</div></div>}

            <FormField label={t('record.measurement.waist')}>
              <TextInput type="number" inputMode="decimal" value={waist} onChange={(e) => setWaist(e.target.value)} />
            </FormField>
            <FormField label={t('record.measurement.hip')}>
              <TextInput type="number" inputMode="decimal" value={hip} onChange={(e) => setHip(e.target.value)} />
            </FormField>
            <FormField label={`${t('record.measurement.bodyFat')} ${t('common.optional')}`}>
              <TextInput type="number" inputMode="decimal" value={bodyFat} onChange={(e) => setBodyFat(e.target.value)} />
            </FormField>
            <FormField label={t('record.weight.dateTime')}>
              <TextInput type="time" value={time} onChange={(e) => setTime(e.target.value)} />
            </FormField>
            <FormField label={t('common.note')}>
              <TextInput value={note} onChange={(e) => setNote(e.target.value)} />
            </FormField>

            <PrimaryButton onClick={save} disabled={!canSave}>{t('common.save')}</PrimaryButton>

            <div className="section-title">{t('home.summary.title')}</div>
            {todaysEntries.length === 0 ? (
              <div className="text-sm text-muted">{t('calendar.noData')}</div>
            ) : (
              <div className="stack">
                {todaysEntries.map((m) => (
                  <div key={m.id} className="row-between text-sm">
                    <span>{m.waistCm}/{m.hipCm} cm{m.bodyFatPct != null ? ` · ${m.bodyFatPct}%` : ''}</span>
                    <button type="button" className="icon-btn" aria-label={t('common.delete')} onClick={() => handleRemove(m.id)}>✕</button>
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
