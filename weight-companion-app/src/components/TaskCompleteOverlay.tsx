import { useNavigate } from 'react-router-dom';
import { BottomSheet } from './feedback';
import { PrimaryButton } from './buttons';
import { CatImage } from './CatImage';
import { useI18n } from '../i18n';
import { useUiStore } from '../stores/uiStore';
import { useRewardStore } from '../stores/rewardStore';

/**
 * 全域掛載:任何任務完成(紀錄驅動或導向型)後跳出的慶祝畫面,不論在哪一頁觸發都會顯示。
 * pendingTaskCompletions 是持久化狀態,所以從紀錄頁返回首頁、甚至重新整理都不會遺失;
 * 只有使用者關閉這個畫面時才清除。
 */
export function TaskCompleteOverlay() {
  const navigate = useNavigate();
  const { t } = useI18n();
  const pending = useUiStore((s) => s.pendingTaskCompletions);
  const clearPendingTaskCompletions = useUiStore((s) => s.clearPendingTaskCompletions);
  const walletBalance = useRewardStore((s) => s.wallet.balance);

  if (import.meta.env.DEV) {
    console.log('[TaskCompleteOverlay] render, pending queue length:', pending.length, pending);
  }

  if (pending.length === 0) return null;

  const isMulti = pending.length > 1;
  const totalReward = pending.reduce((a, c) => a + c.rewardAmount, 0);

  const goHome = () => {
    clearPendingTaskCompletions();
    navigate('/home');
  };

  return (
    <BottomSheet open onClose={clearPendingTaskCompletions} title={t('task.complete')} overlayClassName="task-complete-overlay">
      <div className="stack" style={{ alignItems: 'center', textAlign: 'center' }}>
        <div className="onboarding-cat-hero">
          <CatImage mood="cheer" className="onboarding-cat-hero__img pop" alt={t('cat.alt.cheer')} />
        </div>

        {isMulti ? (
          <>
            <div className="font-bold text-lg">{t('home.multiTaskCompleted', { count: pending.length })}</div>
            <div className="stack" style={{ width: '100%' }}>
              {pending.map((c) => (
                <div key={c.taskId} className="row-between text-sm">
                  <span>{t(c.titleKey)}</span>
                  <span style={{ color: 'var(--color-token)' }}>✨ +{c.rewardAmount}</span>
                </div>
              ))}
            </div>
            <div className="text-sm text-muted">{t('home.taskCompletedToast', { amount: totalReward })}</div>
          </>
        ) : (
          <>
            <div className="font-bold text-lg">{t(pending[0].titleKey)}</div>
            <div className="text-sm text-muted">{t('home.taskCompletedToast', { amount: pending[0].rewardAmount })}</div>
          </>
        )}

        <div className="text-sm">{t('room.shop.balance')}: ✨ {walletBalance}</div>
        <PrimaryButton onClick={goHome}>{t('return.backHome')}</PrimaryButton>
      </div>
    </BottomSheet>
  );
}
