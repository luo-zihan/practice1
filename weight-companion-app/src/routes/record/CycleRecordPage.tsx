import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { AppScaffold, TopAppBar } from '../../components/layout';
import { PrimaryButton, SecondaryButton } from '../../components/buttons';
import { FormField, SegmentedControl } from '../../components/forms';
import { EmptyState, SavedToast } from '../../components/feedback';
import { useI18n } from '../../i18n';
import { useRecordStore } from '../../stores/recordStore';
import { useRecalc } from '../../hooks/useRecalc';
import { useRecordDate } from '../../hooks/useRecordDate';
import { useSavedToast } from '../../hooks/useSavedToast';
import { addDays } from '../../services/dateUtil';

const FLOWS: ('light' | 'medium' | 'heavy')[] = ['light', 'medium', 'heavy'];
const LEVELS: (1 | 2 | 3 | 4 | 5)[] = [1, 2, 3, 4, 5];

export default function CycleRecordPage() {
  const navigate = useNavigate();
  const { t } = useI18n();
  const { date, isLocked, isFuture } = useRecordDate();
  const recalc = useRecalc();
  const { toastMessage, showSaved } = useSavedToast();
  const cycleEntries = useRecordStore((s) => s.cycleEntries);
  const addCycleStart = useRecordStore((s) => s.addCycleStart);
  const addCycleEnd = useRecordStore((s) => s.addCycleEnd);
  const removeCycleEntry = useRecordStore((s) => s.removeCycleEntry);

  const [flow, setFlow] = useState<'light' | 'medium' | 'heavy'>('medium');
  const [pain, setPain] = useState<1 | 2 | 3 | 4 | 5>(1);
  const [fatigue, setFatigue] = useState<1 | 2 | 3 | 4 | 5>(1);
  const [headache, setHeadache] = useState(false);

  const sorted = [...cycleEntries].sort((a, b) => a.startDate.localeCompare(b.startDate));
  const openEntry = sorted.find((c) => !c.endDate);
  const completed = sorted.filter((c) => c.endDate);
  const lastCompleted = completed[completed.length - 1];
  const predictedStart = lastCompleted ? addDays(lastCompleted.startDate, 28) : null;

  const start = () => {
    addCycleStart(date);
    if (!isLocked) recalc(date);
    showSaved(t('common.savedToDate', { date }));
  };

  const end = () => {
    if (!openEntry) return;
    addCycleEnd(openEntry.id, date, { flow, pain, fatigue, headache });
    if (!isLocked) recalc(date);
    showSaved(t('common.savedToDate', { date }));
  };

  const handleRemove = (id: string) => {
    removeCycleEntry(id);
    if (!isLocked) recalc(date);
  };

  return (
    <AppScaffold>
      <TopAppBar title={t('record.cycle.title')} onBack={() => navigate(`/calendar/${date}`)} />
      <div className="stack">
        {isFuture ? (
          <EmptyState icon="🗓️" title={t('calendar.dayDetail.futureNotice')} />
        ) : (
          <>
            {isLocked && <div className="safety-alert"><div className="text-sm">{t('calendar.dayDetail.lockedNotice')}</div></div>}

            {predictedStart && (
              <div className="card">
                <div className="text-sm">{predictedStart}</div>
                <div className="text-xs text-muted">{t('record.cycle.predictedRange')}</div>
              </div>
            )}

            {openEntry ? (
              <div className="card stack">
                <div className="text-sm text-muted">{t('record.cycle.start')}: {openEntry.startDate}</div>
                <FormField label={t('record.cycle.flow')}>
                  <SegmentedControl ariaLabel={t('record.cycle.flow')} value={flow} onChange={setFlow} options={FLOWS.map((f) => ({ value: f, label: t(`record.cycle.flow.${f}`) }))} />
                </FormField>
                <FormField label={t('record.cycle.pain')}>
                  <div className="row">
                    {LEVELS.map((l) => (
                      <SecondaryButton key={l} onClick={() => setPain(l)} style={pain === l ? { outline: '2px solid var(--color-primary)', width: 'auto' } : { width: 'auto' }}>{l}</SecondaryButton>
                    ))}
                  </div>
                </FormField>
                <FormField label={t('record.cycle.fatigue')}>
                  <div className="row">
                    {LEVELS.map((l) => (
                      <SecondaryButton key={l} onClick={() => setFatigue(l)} style={fatigue === l ? { outline: '2px solid var(--color-primary)', width: 'auto' } : { width: 'auto' }}>{l}</SecondaryButton>
                    ))}
                  </div>
                </FormField>
                <label className="row" style={{ cursor: 'pointer' }}>
                  <input type="checkbox" checked={headache} onChange={(e) => setHeadache(e.target.checked)} style={{ width: 20, height: 20 }} />
                  <span>{t('record.cycle.headache')}</span>
                </label>
                <PrimaryButton onClick={end}>{t('record.cycle.end')}</PrimaryButton>
              </div>
            ) : (
              <PrimaryButton onClick={start}>{t('record.cycle.start')}</PrimaryButton>
            )}

            <div className="section-title">{t('home.summary.title')}</div>
            {sorted.length === 0 ? (
              <div className="text-sm text-muted">{t('calendar.noData')}</div>
            ) : (
              <div className="stack">
                {sorted.map((c) => (
                  <div key={c.id} className="row-between text-sm">
                    <span>{c.startDate} → {c.endDate ?? '…'}{c.flow ? ` · ${t(`record.cycle.flow.${c.flow}`)}` : ''}</span>
                    <button type="button" className="icon-btn" aria-label={t('common.delete')} onClick={() => handleRemove(c.id)}>✕</button>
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
