import { PrimaryButton, SecondaryButton } from '../components/buttons';
import { useI18n } from '../i18n';
import { repairBrokenKeys, resetAllLocalData } from '../services/validationService';

export default function DataIntegrityErrorPage({ brokenKeys }: { brokenKeys: string[] }) {
  const { t } = useI18n();

  const repair = () => {
    repairBrokenKeys(brokenKeys);
    window.location.reload();
  };
  const resetLocal = () => {
    resetAllLocalData();
    window.location.reload();
  };

  return (
    <div className="app-shell">
      <div className="screen screen--fullflow" style={{ display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
        <div className="error-state">
          <div className="error-state__icon" aria-hidden="true">⚠️</div>
          <div className="font-bold">{t('error.readFailed.title')}</div>
          <div className="text-sm text-muted">{t('error.readFailed.body')}</div>
          <PrimaryButton style={{ width: 'auto' }} onClick={repair}>{t('error.repair')}</PrimaryButton>
          <SecondaryButton style={{ width: 'auto' }} onClick={resetLocal}>{t('error.resetLocal')}</SecondaryButton>
        </div>
      </div>
    </div>
  );
}
