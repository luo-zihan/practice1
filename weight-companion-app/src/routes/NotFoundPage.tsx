import { useNavigate } from 'react-router-dom';
import { AppScaffold } from '../components/layout';
import { ErrorState } from '../components/feedback';
import { useI18n } from '../i18n';

export default function NotFoundPage() {
  const navigate = useNavigate();
  const { t } = useI18n();
  return (
    <AppScaffold showNav={false}>
      <ErrorState
        title={t('error.routeNotFound.title')}
        body={t('error.routeNotFound.body')}
        onRetry={() => navigate('/home')}
        retryLabel={t('return.backHome')}
      />
    </AppScaffold>
  );
}
