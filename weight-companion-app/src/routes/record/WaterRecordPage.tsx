import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { AppScaffold, TopAppBar } from '../../components/layout';
import { PrimaryButton, SecondaryButton } from '../../components/buttons';
import { FormField, TextInput } from '../../components/forms';
import { EmptyState, ProgressBar, SavedToast } from '../../components/feedback';
import { useI18n } from '../../i18n';
import { useRecordStore } from '../../stores/recordStore';
import { useSettingsStore } from '../../stores/settingsStore';
import { useChallengeStore } from '../../stores/challengeStore';
import { useRecalc } from '../../hooks/useRecalc';
import { useRecordDate } from '../../hooks/useRecordDate';
import { useSavedToast } from '../../hooks/useSavedToast';

const PRESETS = [250, 500, 750];

export default function WaterRecordPage() {
  const navigate = useNavigate();
  const { t } = useI18n();
  const { date, isLocked, isFuture } = useRecordDate();
  const recalc = useRecalc();
  const { toastMessage, showSaved } = useSavedToast();
  const waterEntries = useRecordStore((s) => s.waterEntries);
  const addWater = useRecordStore((s) => s.addWater);
  const undoLastWater = useRecordStore((s) => s.undoLastWater);
  const waterGoalMl = useSettingsStore((s) => s.waterGoalMl);
  const fluidLimit = useChallengeStore((s) => s.challenge?.safety.fluidLimit ?? false);
  const [custom, setCustom] = useState('');
  const [customError, setCustomError] = useState<string | null>(null);

  const todaysEntries = waterEntries.filter((w) => w.date === date);
  const totalMl = todaysEntries.reduce((a, w) => a + w.amountMl, 0);

  const record = (amountMl: number) => {
    if (amountMl <= 0) return;
    addWater(date, amountMl);
    if (!isLocked) recalc(date);
    showSaved(t('common.savedToDate', { date }));
  };

  const undo = () => {
    undoLastWater(date);
    if (!isLocked) recalc(date);
  };

  const addCustom = () => {
    const amount = Number(custom);
    if (!custom || !Number.isFinite(amount) || amount <= 0 || amount > 5000) {
      setCustomError(t('error.formValidation'));
      return;
    }
    setCustomError(null);
    record(amount);
    setCustom('');
  };

  return (
    <AppScaffold>
      <TopAppBar title={t('record.water.title')} onBack={() => navigate(`/calendar/${date}`)} />
      <div className="stack">
        {isFuture ? (
          <EmptyState icon="🗓️" title={t('calendar.dayDetail.futureNotice')} />
        ) : (
          <>
            {isLocked && <div className="safety-alert"><div className="text-sm">{t('calendar.dayDetail.lockedNotice')}</div></div>}
            {fluidLimit && <div className="safety-alert"><div className="text-sm">{t('record.water.fluidLimitNotice')}</div></div>}

            <div className="card">
              <div className="row-between">
                <span className="text-sm text-muted">{t('record.water.todayTotal')}</span>
                <span className="font-bold">{totalMl} ml</span>
              </div>
              <ProgressBar value={totalMl} max={waterGoalMl} label={t('record.water.goal')} />
              <div className="text-xs text-muted">{t('record.water.goal')}: {waterGoalMl} ml</div>
            </div>

            <div className="row wrap">
              {PRESETS.map((amt) => (
                <SecondaryButton key={amt} onClick={() => record(amt)} style={{ width: 'auto' }}>+{amt}ml</SecondaryButton>
              ))}
            </div>

            <FormField label={t('record.water.custom')} error={customError ?? undefined}>
              <div className="row">
                <TextInput type="number" inputMode="numeric" min={1} value={custom} onChange={(e) => { setCustom(e.target.value); setCustomError(null); }} />
                <PrimaryButton style={{ width: 'auto' }} onClick={addCustom}>
                  {t('common.add')}
                </PrimaryButton>
              </div>
            </FormField>

            <SecondaryButton onClick={undo} disabled={todaysEntries.length === 0}>{t('record.water.undoLast')}</SecondaryButton>

            <div className="section-title">{t('home.summary.title')}</div>
            {todaysEntries.length === 0 ? (
              <div className="text-sm text-muted">{t('calendar.noData')}</div>
            ) : (
              <div className="stack">
                {todaysEntries.map((w) => (
                  <div key={w.id} className="row-between text-sm">
                    <span>{w.amountMl} ml</span>
                    <span className="text-muted">{w.createdAt.slice(11, 16)}</span>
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
