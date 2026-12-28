import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { AppScaffold, TopAppBar } from '../../components/layout';
import { ShopItemCard } from '../../components/cards';
import { AssetImage } from '../../components/AssetImage';
import { PrimaryButton, SecondaryButton } from '../../components/buttons';
import { BottomSheet } from '../../components/feedback';
import { useI18n } from '../../i18n';
import { useRoomStore } from '../../stores/roomStore';
import { useRewardStore } from '../../stores/rewardStore';
import { SHOP_ITEMS, type AssetDefinition } from '../../data/roomAssets';

export default function ShopPage() {
  const navigate = useNavigate();
  const { t } = useI18n();
  const inventory = useRoomStore((s) => s.inventory);
  const placeAsset = useRoomStore((s) => s.placeAsset);
  const balance = useRewardStore((s) => s.wallet.balance);
  const purchaseItem = useRewardStore((s) => s.purchaseItem);
  const [message, setMessage] = useState<string | null>(null);
  const [confirmItem, setConfirmItem] = useState<AssetDefinition | null>(null);
  const [justPurchasedId, setJustPurchasedId] = useState<string | null>(null);

  const openConfirm = (item: AssetDefinition) => {
    setJustPurchasedId(null);
    if (balance < item.price) {
      setMessage(t('room.shop.insufficient', { amount: item.price - balance }));
      return;
    }
    setMessage(null);
    setConfirmItem(item);
  };

  const confirmPurchase = () => {
    if (!confirmItem) return;
    const res = purchaseItem(confirmItem.id, confirmItem.price);
    if (res.ok) {
      setMessage(t('room.shop.purchaseSuccess'));
      setJustPurchasedId(confirmItem.id);
    } else if (res.reason === 'insufficient') {
      setMessage(t('room.shop.insufficient', { amount: confirmItem.price - balance }));
    }
    setConfirmItem(null);
  };

  const placeNow = (assetId: string) => {
    const ok = placeAsset(assetId);
    if (ok) navigate('/room/edit');
  };

  const confirmBalanceAfter = confirmItem ? balance - confirmItem.price : null;

  return (
    <AppScaffold>
      <TopAppBar title={t('room.shop')} onBack={() => navigate('/room')} />
      <div className="stack">
        <div className="row-between card">
          <span className="text-sm text-muted">{t('room.shop.balance')}</span>
          <span className="font-bold"><span aria-hidden="true">✨</span> {balance}</span>
        </div>
        {message && <div className="text-sm text-muted">{message}</div>}

        <div className="shop-grid">
          {SHOP_ITEMS.map((item) => {
            const owned = inventory.includes(item.id);
            return (
              <div key={item.id} className="stack" style={{ alignItems: 'center', gap: 4 }}>
                <ShopItemCard
                  assetId={item.id}
                  name={t(item.nameKey)}
                  price={item.price}
                  owned={owned}
                  onBuy={() => openConfirm(item)}
                />
                {/* 黑貓配件(catAccessory)尚未有房間內展示位置,購買後不提供「立即擺放」(見 roomStore.placeAsset 的同一個防呆),
                    改引導去資產庫穿戴——購買本身不會自動穿戴,穿戴是使用者在資產庫另外按「穿戴」才會發生的動作 */}
                {owned && justPurchasedId === item.id && (
                  item.roomCategory === 'catAccessory' ? (
                    <SecondaryButton style={{ width: 'auto' }} onClick={() => navigate('/room/inventory')}>
                      {t('catAccessory.goToInventory')}
                    </SecondaryButton>
                  ) : (
                    <SecondaryButton style={{ width: 'auto' }} onClick={() => placeNow(item.id)}>{t('room.shop.placeNow')}</SecondaryButton>
                  )
                )}
              </div>
            );
          })}
        </div>
      </div>

      <BottomSheet open={!!confirmItem} onClose={() => setConfirmItem(null)} title={t('room.shop.confirmTitle')}>
        {confirmItem && (
          <div className="stack">
            <div className="row" style={{ gap: 12, alignItems: 'center' }}>
              <AssetImage assetId={confirmItem.id} className="shop-confirm__visual" usePreviewScale />
              <span className="font-bold">{t(confirmItem.nameKey)}</span>
            </div>
            <div className="row-between text-sm">
              <span className="text-muted">{t('room.shop.buy')}</span>
              <span className="font-bold"><span aria-hidden="true">✨</span> {confirmItem.price}</span>
            </div>
            <div className="row-between text-sm">
              <span className="text-muted">{t('room.shop.balance')}</span>
              <span className="font-bold"><span aria-hidden="true">✨</span> {balance}</span>
            </div>
            <div className="row-between text-sm">
              <span className="text-muted">{t('room.shop.afterPurchase')}</span>
              <span className="font-bold"><span aria-hidden="true">✨</span> {confirmBalanceAfter}</span>
            </div>
            <PrimaryButton onClick={confirmPurchase}>{t('room.shop.buy')}</PrimaryButton>
            <SecondaryButton onClick={() => setConfirmItem(null)}>{t('common.cancel')}</SecondaryButton>
          </div>
        )}
      </BottomSheet>
    </AppScaffold>
  );
}
