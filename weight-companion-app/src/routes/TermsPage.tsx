import { useNavigate } from 'react-router-dom';
import { AppScaffold, TopAppBar } from '../components/layout';
import { useI18n } from '../i18n';
import { TERMS_OF_USE_LAST_UPDATED, LEGAL_CONTACT_EMAIL } from '../constants/legal';

/**
 * 章節順序即畫面顯示順序,三語共用同一份結構(見 i18n/strings.ts 的 terms.* key),
 * 不會出現「某語言少一節」的情況。內容以目前實際程式功能為準,不描述付費購買星願幣、
 * 退款機制或雲端救援等本專案未提供的服務(見各 body 字串內容本身,這裡只是排版順序)。
 */
const BODY_SECTIONS: { titleKey: string; bodyKey: string }[] = [
  { titleKey: 'terms.section.scope.title', bodyKey: 'terms.section.scope.body' },
  { titleKey: 'terms.section.service.title', bodyKey: 'terms.section.service.body' },
  { titleKey: 'terms.section.health.title', bodyKey: 'terms.section.health.body' },
  { titleKey: 'terms.section.userResponsibility.title', bodyKey: 'terms.section.userResponsibility.body' },
  { titleKey: 'terms.section.dataResponsibility.title', bodyKey: 'terms.section.dataResponsibility.body' },
  { titleKey: 'terms.section.virtualCurrency.title', bodyKey: 'terms.section.virtualCurrency.body' },
  { titleKey: 'terms.section.roomAndAccessories.title', bodyKey: 'terms.section.roomAndAccessories.body' },
  { titleKey: 'terms.section.availability.title', bodyKey: 'terms.section.availability.body' },
  { titleKey: 'terms.section.prohibited.title', bodyKey: 'terms.section.prohibited.body' },
  { titleKey: 'terms.section.ip.title', bodyKey: 'terms.section.ip.body' },
  { titleKey: 'terms.section.updates.title', bodyKey: 'terms.section.updates.body' },
  { titleKey: 'terms.section.liability.title', bodyKey: 'terms.section.liability.body' },
  { titleKey: 'terms.section.termination.title', bodyKey: 'terms.section.termination.body' },
  { titleKey: 'terms.section.changes.title', bodyKey: 'terms.section.changes.body' },
];

export default function TermsPage() {
  const navigate = useNavigate();
  const { t } = useI18n();

  return (
    <AppScaffold>
      <TopAppBar title={t('terms.title')} onBack={() => navigate('/me')} />
      <div className="stack">
        <div className="text-xs text-muted">{t('terms.lastUpdated', { date: TERMS_OF_USE_LAST_UPDATED })}</div>

        {BODY_SECTIONS.map((section) => (
          <div key={section.titleKey} className="card stack">
            <div className="font-bold text-sm">{t(section.titleKey)}</div>
            <p className="text-sm">{t(section.bodyKey)}</p>
          </div>
        ))}

        <div className="card stack">
          <div className="font-bold text-sm">{t('terms.section.contact.title')}</div>
          <p className="text-sm">
            {LEGAL_CONTACT_EMAIL
              ? t('terms.section.contact.body', { email: LEGAL_CONTACT_EMAIL })
              : t('terms.section.contact.bodyPending')}
          </p>
        </div>
      </div>
    </AppScaffold>
  );
}
