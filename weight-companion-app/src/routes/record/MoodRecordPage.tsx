import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { AppScaffold, TopAppBar } from '../../components/layout';
import { PrimaryButton, SecondaryButton } from '../../components/buttons';
import { FormField } from '../../components/forms';
import { EmptyState, SavedToast } from '../../components/feedback';
import { useI18n } from '../../i18n';
import { useRecordStore } from '../../stores/recordStore';
import { useRecalc } from '../../hooks/useRecalc';
import { useRecordDate } from '../../hooks/useRecordDate';
import { useSavedToast } from '../../hooks/useSavedToast';
import type { MoodTag } from '../../types';

const TAGS: MoodTag[] = ['calm', 'happy', 'tired', 'anxious', 'irritable', 'low', 'motivated', 'numb'];
const LEVELS: (1 | 2 | 3 | 4 | 5)[] = [1, 2, 3, 4, 5];

export default function MoodRecordPage() {
  const navigate = useNavigate();
  const { t } = useI18n();
  const { date, isLocked, isFuture } = useRecordDate();
  const recalc = useRecalc();
  const { toastMessage, showSaved } = useSavedToast();
  const moodEntries = useRecordStore((s) => s.moodEntries);
  const addMood = useRecordStore((s) => s.addMood);
  const removeMood = useRecordStore((s) => s.removeMood);

  const [tags, setTags] = useState<MoodTag[]>([]);
  const [stress, setStress] = useState<1 | 2 | 3 | 4 | 5>(3);
  const [energy, setEnergy] = useState<1 | 2 | 3 | 4 | 5>(3);

  const todaysEntries = moodEntries.filter((m) => m.date === date);

  const toggleTag = (tag: MoodTag) => {
    setTags((t2) => (t2.includes(tag) ? t2.filter((x) => x !== tag) : [...t2, tag]));
  };

  const save = () => {
    if (tags.length === 0) return;
    addMood({ date, tags, stress, energy });
    if (!isLocked) recalc(date);
    showSaved(t('common.savedToDate', { date }));
    setTags([]);
  };

  const handleRemove = (id: string) => {
    removeMood(id);
    if (!isLocked) recalc(date);
  };

  return (
    <AppScaffold>
      <TopAppBar title={t('record.mood.title')} onBack={() => navigate(`/calendar/${date}`)} />
      <div className="stack">
        {isFuture ? (
          <EmptyState icon="🗓️" title={t('calendar.dayDetail.futureNotice')} />
        ) : (
          <>
            {isLocked && <div className="safety-alert"><div className="text-sm">{t('calendar.dayDetail.lockedNotice')}</div></div>}

            <FormField label={t('record.mood.tags')}>
              <div className="row wrap">
                {TAGS.map((tag) => (
                  <SecondaryButton key={tag} onClick={() => toggleTag(tag)} style={tags.includes(tag) ? { outline: '2px solid var(--color-primary)', width: 'auto' } : { width: 'auto' }}>
                    {t(`record.mood.${tag}`)}
                  </SecondaryButton>
                ))}
              </div>
            </FormField>
            <FormField label={t('record.mood.stress')}>
              <div className="row">
                {LEVELS.map((l) => (
                  <SecondaryButton key={l} onClick={() => setStress(l)} style={stress === l ? { outline: '2px solid var(--color-primary)', width: 'auto' } : { width: 'auto' }}>{l}</SecondaryButton>
                ))}
              </div>
            </FormField>
            <FormField label={t('record.mood.energy')}>
              <div className="row">
                {LEVELS.map((l) => (
                  <SecondaryButton key={l} onClick={() => setEnergy(l)} style={energy === l ? { outline: '2px solid var(--color-primary)', width: 'auto' } : { width: 'auto' }}>{l}</SecondaryButton>
                ))}
              </div>
            </FormField>
            <PrimaryButton onClick={save} disabled={tags.length === 0}>{t('common.save')}</PrimaryButton>

            <div className="section-title">{t('home.summary.title')}</div>
            {todaysEntries.length === 0 ? (
              <div className="text-sm text-muted">{t('calendar.noData')}</div>
            ) : (
              <div className="stack">
                {todaysEntries.map((m) => (
                  <div key={m.id} className="row-between text-sm">
                    <span>{m.tags.map((tag) => t(`record.mood.${tag}`)).join(', ')}</span>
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
