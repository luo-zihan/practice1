import { useNavigate } from 'react-router-dom';
import { AppScaffold, TopAppBar } from '../components/layout';
import { useI18n } from '../i18n';
import { PRIVACY_POLICY_LAST_UPDATED, LEGAL_CONTACT_EMAIL } from '../constants/legal';

const HEALTH_ITEM_KEYS = Array.from({ length: 9 }, (_, i) => `privacy.section.dataCollected.health.item${i + 1}`);
const APP_STATE_ITEM_KEYS = Array.from({ length: 6 }, (_, i) => `privacy.section.dataCollected.appState.item${i + 1}`);

/**
 * 章節順序即畫面顯示順序,三語共用同一份結構(見 i18n/strings.ts 的 privacy.* key),
 * 不會出現「某語言少一節」的情況。內容以目前實際程式功能為準,不描述帳號登入、雲端同步
 * 或本專案未使用的第三方服務(見各 body 字串內容本身,這裡只是排版順序)。
 */
const BODY_SECTIONS: { titleKey: string; bodyKey: string }[] = [
  { titleKey: 'privacy.section.dataUse.title', bodyKey: 'privacy.section.dataUse.body' },
  { titleKey: 'privacy.section.storage.title', bodyKey: 'privacy.section.storage.body' },
  { titleKey: 'privacy.section.backup.title', bodyKey: 'privacy.section.backup.body' },
  { titleKey: 'privacy.section.deletion.title', bodyKey: 'privacy.section.deletion.body' },
  { titleKey: 'privacy.section.thirdParty.title', bodyKey: 'privacy.section.thirdParty.body' },
  { titleKey: 'privacy.section.permissions.title', bodyKey: 'privacy.section.permissions.body' },
  { titleKey: 'privacy.section.health.title', bodyKey: 'privacy.section.health.body' },
  { titleKey: 'privacy.section.minors.title', bodyKey: 'privacy.section.minors.body' },
  { titleKey: 'privacy.section.changes.title', bodyKey: 'privacy.section.changes.body' },
];

export default function PrivacyPolicyPage() {
  const navigate = useNavigate();
  const { t } = useI18n();

  return (
    <AppScaffold>
      <TopAppBar title={t('privacy.title')} onBack={() => navigate('/me')} />
      <div className="stack">
        <div className="text-xs text-muted">{t('privacy.lastUpdated', { date: PRIVACY_POLICY_LAST_UPDATED })}</div>

        <div className="card stack">
          <div className="font-bold text-sm">{t('privacy.section.dataCollected.title')}</div>
          <div className="text-sm">{t('privacy.section.dataCollected.health.title')}</div>
          <ul className="privacy-list text-sm">
            {HEALTH_ITEM_KEYS.map((key) => <li key={key}>{t(key)}</li>)}
          </ul>
          <div className="text-sm">{t('privacy.section.dataCollected.appState.title')}</div>
          <ul className="privacy-list text-sm">
            {APP_STATE_ITEM_KEYS.map((key) => <li key={key}>{t(key)}</li>)}
          </ul>
        </div>

        {BODY_SECTIONS.map((section) => (
          <div key={section.titleKey} className="card stack">
            <div className="font-bold text-sm">{t(section.titleKey)}</div>
            <p className="text-sm">{t(section.bodyKey)}</p>
          </div>
        ))}

        <div className="card stack">
          <div className="font-bold text-sm">{t('privacy.section.contact.title')}</div>
          <p className="text-sm">
            {LEGAL_CONTACT_EMAIL
              ? t('privacy.section.contact.body', { email: LEGAL_CONTACT_EMAIL })
              : t('privacy.section.contact.bodyPending')}
          </p>
        </div>
      </div>
    </AppScaffold>
  );
}
