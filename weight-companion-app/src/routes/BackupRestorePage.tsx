import { useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { AppScaffold, TopAppBar } from '../components/layout';
import { PrimaryButton, SecondaryButton, DangerButton } from '../components/buttons';
import { FormField, SegmentedControl, TextInput } from '../components/forms';
import { ErrorState, ConfirmDialog } from '../components/feedback';
import { useI18n } from '../i18n';
import { useSettingsStore } from '../stores/settingsStore';
import { useUserStore } from '../stores/userStore';
import { useChallengeStore } from '../stores/challengeStore';
import { useTaskStore } from '../stores/taskStore';
import { useRecordStore } from '../stores/recordStore';
import { useRewardStore } from '../stores/rewardStore';
import { useRoomStore } from '../stores/roomStore';
import { useUiStore } from '../stores/uiStore';
import { useSafetyStore } from '../stores/safetyStore';
import { usePrototypeStore } from '../stores/prototypeStore';
import { todayStr } from '../services/dateUtil';
import { buildBackupFilename, type BackupFile, type BackupSummary } from '../services/backupService';
import { applyImport, exportBackupNow, previewBackupFile, type ImportMode } from '../services/backupStoreBridge';
import { isClearConfirmationValid } from '../utils/clearAllConfirmation';

function downloadJson(filename: string, data: unknown) {
  const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

type ExportUiState = 'idle' | 'success' | 'failed';
type ImportUiStage = 'idle' | 'confirming' | 'success' | 'failed';
type ClearStage = 'idle' | 'step1' | 'step2';

export default function BackupRestorePage() {
  const navigate = useNavigate();
  const { t, lang } = useI18n();
  const fileInputRef = useRef<HTMLInputElement>(null);

  const [exportState, setExportState] = useState<ExportUiState>('idle');

  const [importStage, setImportStage] = useState<ImportUiStage>('idle');
  const [pendingFile, setPendingFile] = useState<BackupFile | null>(null);
  const [pendingSummary, setPendingSummary] = useState<BackupSummary | null>(null);
  const [importMode, setImportMode] = useState<ImportMode>('merge');
  const [importErrorKey, setImportErrorKey] = useState<string | null>(null);

  const [clearStage, setClearStage] = useState<ClearStage>('idle');
  const [clearAckChecked, setClearAckChecked] = useState(false);
  const [clearTypedText, setClearTypedText] = useState('');
  const [clearMismatch, setClearMismatch] = useState(false);
  const [cleared, setCleared] = useState(false);

  const settingsResetAll = useSettingsStore((s) => s.resetAll);
  const userResetAll = useUserStore((s) => s.resetAll);
  const challengeResetAll = useChallengeStore((s) => s.resetAll);
  const taskResetAll = useTaskStore((s) => s.resetAll);
  const recordResetAll = useRecordStore((s) => s.resetAll);
  const rewardResetAll = useRewardStore((s) => s.resetAll);
  const roomResetAll = useRoomStore((s) => s.resetAll);
  const uiResetAll = useUiStore((s) => s.resetAll);
  const safetyResetAll = useSafetyStore((s) => s.resetAll);
  const prototypeResetAll = usePrototypeStore((s) => s.resetAll);

  const runExport = () => {
    const result = exportBackupNow(lang);
    if (!result.ok) {
      setExportState('failed');
      return;
    }
    try {
      downloadJson(buildBackupFilename(todayStr()), result.file);
      setExportState('success');
    } catch {
      setExportState('failed');
    }
  };

  const handleFileSelected = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    try {
      const raw = await file.text();
      const preview = previewBackupFile(raw);
      if (!preview.ok) {
        setImportErrorKey(preview.error);
        setImportStage('failed');
        return;
      }
      setPendingFile(preview.file);
      setPendingSummary(preview.summary);
      setImportErrorKey(null);
      setImportStage('confirming');
    } catch {
      setImportErrorKey('invalidJson');
      setImportStage('failed');
    }
  };

  const confirmImport = () => {
    if (!pendingFile) return;
    const outcome = applyImport(pendingFile, importMode);
    if (!outcome.ok) {
      setImportErrorKey(outcome.error);
      setImportStage('failed');
      return;
    }
    setImportStage('success');
    setPendingFile(null);
    setPendingSummary(null);
  };

  const cancelImport = () => {
    setImportStage('idle');
    setPendingFile(null);
    setPendingSummary(null);
    setImportErrorKey(null);
  };

  const requiredClearPhrase = t('deleteAll.title');

  const executeClear = () => {
    if (!isClearConfirmationValid(clearTypedText, requiredClearPhrase)) {
      setClearMismatch(true);
      return;
    }
    try {
      settingsResetAll();
      userResetAll();
      challengeResetAll();
      taskResetAll();
      recordResetAll();
      rewardResetAll();
      roomResetAll();
      uiResetAll();
      safetyResetAll();
      prototypeResetAll();
      setCleared(true);
      navigate('/onboarding/language');
    } catch {
      // 清除本身呼叫的是既有 store 的 resetAll(),各自沒有可能失敗的外部 I/O,這裡仍保留 try/catch
      // 作為最後防線,不讓未預期的例外讓畫面卡在一半的清除狀態
      setClearStage('idle');
    }
  };

  return (
    <AppScaffold>
      <TopAppBar title={t('backup.title')} onBack={() => navigate('/me')} />
      <div className="stack">
        <div className="section-title">{t('backup.export.title')}</div>
        <div className="card stack">
          <p className="text-sm text-muted">{t('backup.export.body')}</p>
          {exportState === 'failed' ? (
            <ErrorState title={t('backup.failedTitle')} body={t('backup.failedBody')} onRetry={runExport} retryLabel={t('common.retry')} />
          ) : (
            <>
              <PrimaryButton onClick={runExport} style={{ width: 'auto' }}>{t('backup.export.button')}</PrimaryButton>
              {exportState === 'success' && <div className="text-sm text-muted" role="status">{t('backup.export.success')}</div>}
            </>
          )}
        </div>

        <div className="section-title">{t('restore.title')}</div>
        <div className="card stack">
          <p className="text-sm text-muted">{t('restore.body')}</p>

          {importStage === 'idle' && (
            <>
              <input
                ref={fileInputRef}
                type="file"
                accept="application/json"
                onChange={handleFileSelected}
                style={{ display: 'none' }}
                aria-hidden="true"
              />
              <SecondaryButton style={{ width: 'auto' }} onClick={() => fileInputRef.current?.click()}>
                {t('restore.selectFile')}
              </SecondaryButton>
            </>
          )}

          {importStage === 'failed' && (
            <ErrorState
              title={t('restore.error.generic')}
              body={importErrorKey ? t(`restore.error.${importErrorKey}`) : t('restore.error.generic')}
              onRetry={cancelImport}
              retryLabel={t('common.retry')}
            />
          )}

          {importStage === 'confirming' && pendingSummary && (
            <div className="stack">
              <div className="row-between text-sm">
                <span className="text-muted">{t('restore.fileInfo.createdAt')}</span>
                <span>{pendingSummary.exportedAt.slice(0, 10)}</span>
              </div>
              <div className="row-between text-sm">
                <span className="text-muted">{t('restore.fileInfo.appVersion')}</span>
                <span>{pendingSummary.appVersion}</span>
              </div>
              <div className="row-between text-sm">
                <span className="text-muted">{t('restore.fileInfo.records')}</span>
                <span>{pendingSummary.recordCount}</span>
              </div>
              <div className="row-between text-sm">
                <span className="text-muted">{t('restore.fileInfo.roomAssets')}</span>
                <span>{pendingSummary.roomAssetCount}</span>
              </div>

              <FormField label={t('restore.modeTitle')}>
                <SegmentedControl
                  ariaLabel={t('restore.modeTitle')}
                  value={importMode}
                  onChange={setImportMode}
                  options={[{ value: 'merge', label: t('restore.mode.merge') }, { value: 'overwrite', label: t('restore.mode.overwrite') }]}
                />
              </FormField>
              <div className="text-xs text-muted">{importMode === 'merge' ? t('restore.mode.merge.desc') : t('restore.mode.overwrite.desc')}</div>

              <PrimaryButton onClick={confirmImport} style={{ width: 'auto' }}>{t('common.confirm')}</PrimaryButton>
              <SecondaryButton onClick={cancelImport} style={{ width: 'auto' }}>{t('common.cancel')}</SecondaryButton>
            </div>
          )}

          {importStage === 'success' && <div className="text-sm text-muted" role="status">{t('restore.success')}</div>}
        </div>

        <div className="section-title">{t('deleteAll.title')}</div>
        <div className="card stack">
          {cleared ? (
            <div className="text-sm text-muted" role="status">{t('deleteAll.done')}</div>
          ) : (
            <DangerButton onClick={() => setClearStage('step1')} style={{ width: 'auto' }}>{t('deleteAll.execute')}</DangerButton>
          )}
        </div>
      </div>

      <ConfirmDialog
        open={clearStage === 'step1'}
        title={t('deleteAll.title')}
        body={`${t('deleteAll.warning')} ${t('deleteAll.externalBackupNotice')}`}
        confirmLabel={t('deleteAll.step1Continue')}
        cancelLabel={t('common.cancel')}
        onConfirm={() => { setClearStage('step2'); setClearAckChecked(false); setClearTypedText(''); setClearMismatch(false); }}
        onCancel={() => setClearStage('idle')}
      />

      {clearStage === 'step2' && (
        <div className="overlay overlay--center" role="presentation" onClick={() => setClearStage('idle')}>
          <div className="confirm-dialog" role="alertdialog" aria-modal="true" aria-label={t('deleteAll.step2Title')} onClick={(e) => e.stopPropagation()}>
            <div className="font-bold text-lg">{t('deleteAll.step2Title')}</div>
            <label className="row" style={{ cursor: 'pointer' }}>
              <input type="checkbox" checked={clearAckChecked} onChange={(e) => setClearAckChecked(e.target.checked)} style={{ width: 20, height: 20 }} />
              <span className="text-sm">{t('deleteAll.confirmStep1')}</span>
            </label>
            <FormField label={t('deleteAll.confirmTextInstruction', { phrase: requiredClearPhrase })} error={clearMismatch ? t('deleteAll.confirmTextMismatch') : undefined}>
              <TextInput
                value={clearTypedText}
                onChange={(e) => { setClearTypedText(e.target.value); setClearMismatch(false); }}
                aria-label={t('deleteAll.confirmTextInstruction', { phrase: requiredClearPhrase })}
              />
            </FormField>
            <div className="row">
              <SecondaryButton onClick={() => setClearStage('idle')}>{t('common.cancel')}</SecondaryButton>
              <DangerButton onClick={executeClear} disabled={!clearAckChecked || clearTypedText.trim().length === 0}>
                {t('deleteAll.execute')}
              </DangerButton>
            </div>
          </div>
        </div>
      )}
    </AppScaffold>
  );
}
