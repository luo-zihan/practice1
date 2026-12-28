import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { AppScaffold, TopAppBar } from '../../components/layout';
import { PrimaryButton, SecondaryButton } from '../../components/buttons';
import { FormField, TextInput, SegmentedControl } from '../../components/forms';
import { EmptyState, SavedToast } from '../../components/feedback';
import { useI18n } from '../../i18n';
import { useRecordStore } from '../../stores/recordStore';
import { useRecalc } from '../../hooks/useRecalc';
import { useRecordDate } from '../../hooks/useRecordDate';
import { useSavedToast } from '../../hooks/useSavedToast';
import { formatLocalTimeInputValue } from '../../services/dateUtil';
import type { CravingAction, CravingTrigger, MoodTag } from '../../types';

const LEVELS: (1 | 2 | 3 | 4 | 5)[] = [1, 2, 3, 4, 5];
const TRIGGERS: CravingTrigger[] = ['stress', 'boredom', 'tired', 'social', 'habit', 'other'];
const EMOTIONS: MoodTag[] = ['calm', 'happy', 'tired', 'anxious', 'irritable', 'low', 'motivated', 'numb'];
const ACTIONS: CravingAction[] = ['ate', 'drankWater', 'distracted', 'walked', 'didNothing', 'other'];

export default function CravingRecordPage() {
  const navigate = useNavigate();
  const { t } = useI18n();
  const { date, isLocked, isFuture } = useRecordDate();
  const recalc = useRecalc();
  const { toastMessage, showSaved } = useSavedToast();
  const cravingEntries = useRecordStore((s) => s.cravingEntries);
  const addCraving = useRecordStore((s) => s.addCraving);
  const removeCraving = useRecordStore((s) => s.removeCraving);

  const [intensity, setIntensity] = useState<1 | 2 | 3 | 4 | 5>(3);
  const [trigger, setTrigger] = useState<CravingTrigger>('stress');
  const [emotion, setEmotion] = useState<MoodTag>('calm');
  const [action, setAction] = useState<CravingAction>('drankWater');
  const [note, setNote] = useState('');

  const todaysEntries = cravingEntries.filter((c) => c.date === date);

  const save = () => {
    addCraving({
      date, time: formatLocalTimeInputValue(), intensity, trigger, emotion, action, note: note || undefined,
    });
    if (!isLocked) recalc(date);
    showSaved(t('common.savedToDate', { date }));
    setNote('');
  };

  const handleRemove = (id: string) => {
    removeCraving(id);
    if (!isLocked) recalc(date);
  };

  return (
    <AppScaffold>
      <TopAppBar title={t('record.craving.title')} onBack={() => navigate(`/calendar/${date}`)} />
      <div className="stack">
        {isFuture ? (
          <EmptyState icon="🗓️" title={t('calendar.dayDetail.futureNotice')} />
        ) : (
          <>
            {isLocked && <div className="safety-alert"><div className="text-sm">{t('calendar.dayDetail.lockedNotice')}</div></div>}

            <FormField label={t('record.craving.intensity')}>
              <div className="row">
                {LEVELS.map((l) => (
                  <SecondaryButton key={l} onClick={() => setIntensity(l)} style={intensity === l ? { outline: '2px solid var(--color-primary)', width: 'auto' } : { width: 'auto' }}>{l}</SecondaryButton>
                ))}
              </div>
            </FormField>

            <FormField label={t('record.craving.trigger')}>
              <SegmentedControl ariaLabel={t('record.craving.trigger')} value={trigger} onChange={setTrigger} options={TRIGGERS.map((v) => ({ value: v, label: t(`record.craving.trigger.${v}`) }))} />
            </FormField>

            <FormField label={t('record.craving.emotion')}>
              <SegmentedControl ariaLabel={t('record.craving.emotion')} value={emotion} onChange={setEmotion} options={EMOTIONS.map((v) => ({ value: v, label: t(`record.mood.${v}`) }))} />
            </FormField>

            <FormField label={t('record.craving.action')}>
              <SegmentedControl ariaLabel={t('record.craving.action')} value={action} onChange={setAction} options={ACTIONS.map((v) => ({ value: v, label: t(`record.craving.action.${v}`) }))} />
            </FormField>

            <FormField label={t('common.note')}>
              <TextInput value={note} onChange={(e) => setNote(e.target.value)} />
            </FormField>

            <PrimaryButton onClick={save}>{t('common.save')}</PrimaryButton>

            <div className="section-title">{t('home.summary.title')}</div>
            {todaysEntries.length === 0 ? (
              <div className="text-sm text-muted">{t('calendar.noData')}</div>
            ) : (
              <div className="stack">
                {todaysEntries.map((c) => (
                  <div key={c.id} className="row-between text-sm">
                    <span>{c.intensity} · {t(`record.craving.trigger.${c.trigger}`)} · {t(`record.craving.action.${c.action}`)}</span>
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
