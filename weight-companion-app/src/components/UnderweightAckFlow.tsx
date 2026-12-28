import { useState } from 'react';
import { PrimaryButton, SecondaryButton } from './buttons';
import { CheckboxRow } from './forms';
import { BottomSheet, ConfirmDialog } from './feedback';
import { CatCompanionCard } from './cards';
import { useI18n } from '../i18n';
import { useSafetyStore } from '../stores/safetyStore';
import { kgToDisplayWeight } from '../services/unitUtil';
import { CURRENT_WARNING_VERSION } from '../utils/underweightAcknowledgement';

const CAT_LINES = ['underweight.catFeedback.main', 'underweight.catFeedback.alt1', 'underweight.catFeedback.alt2'];
const RISK_KEYS = ['risk1', 'risk2', 'risk3', 'risk4', 'risk5', 'risk6', 'risk7', 'risk8'];

/**
 * 過輕目標知情確認流程,供 Onboarding Step B 與挑戰進行中的「編輯目標體重」共用,
 * 兩處的風險提醒/checkbox/二次確認/保存後陪伴卡文案與規則必須完全一致,才集中在這裡而不各自寫一份。
 * 只負責「這個目標需不需要走過輕確認、確認完要不要保存」,實際把 targetWeightKg 寫進 draft 或 challenge
 * 是呼叫端的事,透過 onSaved 回呼完成。
 */
export function UnderweightAckFlow({
  heightCm, currentWeightKg, targetWeightKg, targetBmi, requiresAck, hasValidAck, severity, unitWeight, onSaved,
}: {
  heightCm?: number;
  currentWeightKg?: number;
  targetWeightKg?: number;
  targetBmi: number | null;
  requiresAck: boolean;
  hasValidAck: boolean;
  severity: 'underweight' | 'severely_underweight';
  unitWeight: 'kg' | 'lb';
  onSaved: (targetWeightKg: number) => void;
}) {
  const { t, lang } = useI18n();
  const addAck = useSafetyStore((s) => s.addUnderweightAcknowledgement);

  const [warningSheetOpen, setWarningSheetOpen] = useState(false);
  const [checkboxChecked, setCheckboxChecked] = useState(false);
  const [secondConfirmOpen, setSecondConfirmOpen] = useState(false);
  const [justSavedForTarget, setJustSavedForTarget] = useState<number | null>(null);
  const [catLineKey, setCatLineKey] = useState<string | null>(null);

  if (!requiresAck) return null;

  const fmt = (kg: number) => kgToDisplayWeight(kg, unitWeight).toFixed(1);
  const showCatCard = justSavedForTarget != null && targetWeightKg != null && Math.abs(justSavedForTarget - targetWeightKg) < 0.05;

  const openWarningFlow = () => {
    setCheckboxChecked(hasValidAck);
    setWarningSheetOpen(true);
  };

  const openSecondConfirm = () => {
    setWarningSheetOpen(false);
    setSecondConfirmOpen(true);
  };

  const confirmSave = () => {
    if (!heightCm || !targetWeightKg || targetBmi == null) return;
    addAck({
      targetWeightKg,
      targetBMI: targetBmi,
      heightCmSnapshot: heightCm,
      currentWeightKgSnapshot: currentWeightKg,
      warningVersion: CURRENT_WARNING_VERSION,
      language: lang,
      checkboxConfirmed: true,
      secondConfirmationConfirmed: true,
      severity,
    });
    onSaved(targetWeightKg);
    setSecondConfirmOpen(false);
    setCatLineKey(severity === 'severely_underweight' ? 'underweight.catFeedback.severe' : CAT_LINES[Math.floor(Math.random() * CAT_LINES.length)]);
    setJustSavedForTarget(targetWeightKg);
  };

  return (
    <>
      {!hasValidAck && (
        <PrimaryButton onClick={openWarningFlow}>{t('onboarding.target.startAcknowledgement')}</PrimaryButton>
      )}
      {hasValidAck && (
        <div className="row-between text-sm">
          <span className="text-muted">✓ {t('onboarding.target.acknowledged')}</span>
          <SecondaryButton style={{ width: 'auto' }} onClick={openWarningFlow}>{t('onboarding.target.reviewAcknowledgement')}</SecondaryButton>
        </div>
      )}

      {showCatCard && catLineKey && (
        <CatCompanionCard message={t(catLineKey)} mood="idle" size="hero" safety />
      )}

      <BottomSheet open={warningSheetOpen} onClose={() => setWarningSheetOpen(false)}>
        <div className="ack-sheet">
          <div className="ack-sheet__header">
            <div className="font-bold text-lg">{t(severity === 'severely_underweight' ? 'underweight.warning.titleSevere' : 'underweight.warning.title')}</div>
            <div className="text-sm text-muted" style={{ marginTop: 6 }}>{t('onboarding.target.weight')}: {targetWeightKg != null ? fmt(targetWeightKg) : ''} {unitWeight}</div>
            <div className="row-between text-sm" style={{ marginTop: 2 }}>
              <span className="text-muted">{t('bmi.target.title')}</span>
              <span className="font-bold">{targetBmi != null ? targetBmi.toFixed(1) : ''}</span>
            </div>
            <div className="row-between text-sm">
              <span className="text-muted">{t('bmi.target.statusLabel')}</span>
              <span className="font-bold">{t('bmi.status.underweight')}</span>
            </div>
          </div>

          <div className="ack-sheet__scroll">
            <p className="text-sm" style={{ margin: 0 }}>{t('underweight.warning.classificationLine')}</p>

            {severity === 'severely_underweight' && (
              <div className="ack-sheet__severe-notice">
                <div className="ack-sheet__severe-label">{t('underweight.warning.severeLabel')}</div>
                <div className="text-sm">{t('underweight.warning.severeExtra')}</div>
              </div>
            )}

            <p className="text-sm font-bold" style={{ margin: 0 }}>{t('underweight.warning.riskIntro')}</p>
            <ul className="ack-sheet__risk-list text-sm">
              {RISK_KEYS.map((k) => (
                <li key={k}>{t(`underweight.warning.${k}`)}</li>
              ))}
            </ul>
            <p className="text-xs text-muted" style={{ margin: 0 }}>{t('underweight.warning.footnote')}</p>
          </div>

          <div className="ack-sheet__footer">
            <CheckboxRow checked={checkboxChecked} onChange={setCheckboxChecked} label={t('underweight.checkbox.label')} />
            {!checkboxChecked && <div className="text-xs text-muted">{t('underweight.checkbox.disabledHint')}</div>}
            <PrimaryButton onClick={openSecondConfirm} disabled={!checkboxChecked}>{t('underweight.confirmButton')}</PrimaryButton>
            <SecondaryButton onClick={() => setWarningSheetOpen(false)}>{t('underweight.secondConfirm.cancel')}</SecondaryButton>
          </div>
        </div>
      </BottomSheet>

      <ConfirmDialog
        open={secondConfirmOpen}
        title={t('underweight.secondConfirm.title')}
        body={t(severity === 'severely_underweight' ? 'underweight.secondConfirm.bodySevere' : 'underweight.secondConfirm.body', {
          weight: targetWeightKg != null ? fmt(targetWeightKg) : '',
          bmi: targetBmi != null ? targetBmi.toFixed(1) : '',
        })}
        confirmLabel={t('underweight.secondConfirm.confirm')}
        cancelLabel={t('underweight.secondConfirm.cancel')}
        onConfirm={confirmSave}
        onCancel={() => setSecondConfirmOpen(false)}
      />
    </>
  );
}
