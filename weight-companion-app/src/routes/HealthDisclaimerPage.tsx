import { useNavigate } from 'react-router-dom';
import { AppScaffold, TopAppBar } from '../components/layout';
import { useI18n } from '../i18n';

const POINT_KEYS = [
  'disclaimer.point1', 'disclaimer.point2', 'disclaimer.point3', 'disclaimer.point4',
  'disclaimer.point5', 'disclaimer.point6', 'disclaimer.point7',
];

/**
 * 這是「查看」用的正式頁,不是新的同意關卡——onboarding 的 SafetyPage 早就有一個必經的
 * 簡短免責聲明畫面,完成 onboarding 就代表使用者已經看過並同意過;這裡只是提供更完整的內容,
 * 讓使用者隨時能從「我的」頁再回來查看,不會每次打開 App 都重新要求同意一次。
 */
export default function HealthDisclaimerPage() {
  const navigate = useNavigate();
  const { t } = useI18n();
  return (
    <AppScaffold>
      <TopAppBar title={t('disclaimer.title')} onBack={() => navigate('/me')} />
      <div className="stack">
        {POINT_KEYS.map((key) => (
          <div key={key} className="card">
            <p className="text-sm">{t(key)}</p>
          </div>
        ))}
      </div>
    </AppScaffold>
  );
}
