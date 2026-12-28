import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { AppScaffold, TopAppBar } from '../../components/layout';
import { CatCompanionCard } from '../../components/cards';
import { SecondaryButton } from '../../components/buttons';
import { useI18n } from '../../i18n';
import { useRoomStore } from '../../stores/roomStore';
import { ASSET_DEFINITIONS, findAsset } from '../../data/roomAssets';
import { hasCatAccessoryOverlayArt } from '../../data/catAssets';

const TAP_MESSAGES = ['room.cat.tap1', 'room.cat.tap2', 'room.cat.tap3'];

/**
 * 小黑頁的「配件」區塊是最小可用版本:只列出已擁有的黑貓配件,提供穿戴/取消穿戴,
 * 不做拖曳排列、多件同時穿戴、或其他完整換裝系統才有的功能(第一版一次只能穿戴一件)。
 * 穿戴狀態變更後上方的 CatCompanionCard 預覽會立即跟著重新渲染,不需要另外刷新頁面。
 */
export default function CatPage() {
  const navigate = useNavigate();
  const { t } = useI18n();
  const inventory = useRoomStore((s) => s.inventory);
  const catAccessoryId = useRoomStore((s) => s.catAccessoryId);
  const equipCatAccessory = useRoomStore((s) => s.equipCatAccessory);
  const unequipCatAccessory = useRoomStore((s) => s.unequipCatAccessory);
  const [tapIndex, setTapIndex] = useState(0);

  const ownedAccessories = ASSET_DEFINITIONS.filter((def) => def.roomCategory === 'catAccessory' && inventory.includes(def.id));
  const equippedName = catAccessoryId ? findAsset(catAccessoryId)?.nameKey : undefined;

  return (
    <AppScaffold>
      <TopAppBar title={t('room.cat')} onBack={() => navigate('/room')} />
      <div className="stack">
        <CatCompanionCard
          message={t(TAP_MESSAGES[tapIndex])}
          onTap={() => setTapIndex((i) => (i + 1) % TAP_MESSAGES.length)}
          accessoryId={catAccessoryId}
          accessoryPlacement="catPage"
        />

        <div className="section-title">{t('catAccessory.title')}</div>
        <div className="text-sm text-muted">{equippedName ? t(equippedName) : t('catAccessory.none')}</div>
        {/* 穿戴中但正式前後分層 overlay 素材還沒到位時,誠實告知,不繼續顯示舊版浮在黑貓上方的完整圖片 */}
        {catAccessoryId && !hasCatAccessoryOverlayArt(catAccessoryId) && (
          <div className="text-xs text-muted">{t('catAccessory.overlayPending')}</div>
        )}

        {ownedAccessories.length > 0 && (
          <div className="row wrap" style={{ gap: 8 }}>
            {ownedAccessories.map((def) => (
              catAccessoryId === def.id ? (
                <SecondaryButton key={def.id} style={{ width: 'auto' }} aria-label={t('catAccessory.unequip')} onClick={() => unequipCatAccessory()}>
                  {t(def.nameKey)} · {t('catAccessory.unequip')}
                </SecondaryButton>
              ) : (
                <SecondaryButton key={def.id} style={{ width: 'auto' }} aria-label={t('catAccessory.equip')} onClick={() => equipCatAccessory(def.id)}>
                  {t(def.nameKey)} · {t('catAccessory.equip')}
                </SecondaryButton>
              )
            ))}
          </div>
        )}

        <SecondaryButton onClick={() => navigate('/room/inventory')}>{t('room.cat.accessories')}</SecondaryButton>
      </div>
    </AppScaffold>
  );
}
