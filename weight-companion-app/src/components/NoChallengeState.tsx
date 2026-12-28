import { useNavigate } from 'react-router-dom';
import { EmptyState } from './feedback';
import { PrimaryButton } from './buttons';
import { useI18n } from '../i18n';

/** 這些次要流程頁需要一個現有挑戰才有意義;挑戰不存在時(例如已封存)清楚告知並帶回首頁,而非留白畫面 */
export function NoChallengeState() {
  const navigate = useNavigate();
  const { t } = useI18n();
  return (
    <EmptyState
      icon="🐈‍⬛"
      title={t('generic.notFoundReturning')}
      action={<PrimaryButton style={{ width: 'auto' }} onClick={() => navigate('/home')}>{t('return.backHome')}</PrimaryButton>}
    />
  );
}
