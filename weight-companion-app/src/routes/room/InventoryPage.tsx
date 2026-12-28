import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { AppScaffold, TopAppBar } from '../../components/layout';
import { AssetCard } from '../../components/cards';
import { SecondaryButton } from '../../components/buttons';
import { CatWithAccessory } from '../../components/CatImage';
import { hasCatAccessoryOverlayArt } from '../../data/catAssets';
import { useI18n } from '../../i18n';
import { useRoomStore } from '../../stores/roomStore';
import {
  ASSET_DEFINITIONS, ROOM_CATEGORY_ORDER, findAsset, isFloorBackgroundCandidate, type AssetDefinition, type RoomCategory,
} from '../../data/roomAssets';

const CATEGORY_LABEL_KEY: Record<RoomCategory, string> = {
  furniture: 'room.category.furniture',
  decor: 'room.category.decor',
  wallFloor: 'room.category.wallFloor',
  catAccessory: 'room.category.catAccessory',
};

export default function InventoryPage() {
  const navigate = useNavigate();
  const { t } = useI18n();
  const inventory = useRoomStore((s) => s.inventory);
  const roomLayout = useRoomStore((s) => s.roomLayout);
  const floorBackgroundId = useRoomStore((s) => s.floorBackgroundId);
  const catAccessoryId = useRoomStore((s) => s.catAccessoryId);
  const placeAsset = useRoomStore((s) => s.placeAsset);
  const removeByAssetId = useRoomStore((s) => s.removeByAssetId);
  const equipCatAccessory = useRoomStore((s) => s.equipCatAccessory);
  const unequipCatAccessory = useRoomStore((s) => s.unequipCatAccessory);
  const [filter, setFilter] = useState<'all' | RoomCategory>('all');

  const placedIds = new Set(roomLayout.map((r) => r.assetId));
  // 地板背景資產(如 wood_floor)不會出現在 roomLayout,而是由 floorBackgroundId 這個專用槽位決定,
  // 「是否已套用」要看它是不是目前選中的地板背景,不能沿用一般 instance 的 placedIds 判斷方式
  const isPlaced = (def: AssetDefinition) => (isFloorBackgroundCandidate(def) ? floorBackgroundId === def.id : placedIds.has(def.id));
  const ownedDefs = ASSET_DEFINITIONS.filter((def) => inventory.includes(def.id));
  const items: AssetDefinition[] = ownedDefs.filter((def) => filter === 'all' || def.roomCategory === filter);

  const place = (assetId: string) => {
    const ok = placeAsset(assetId);
    if (ok) navigate('/room/edit');
  };

  return (
    <AppScaffold>
      <TopAppBar title={t('room.inventory')} onBack={() => navigate('/room')} />

      {/* 黑貓配件即時預覽:穿戴/取消穿戴後 catAccessoryId 一變,這裡就跟著重新渲染,
          不需要離開資產庫、也不需要另外接任何「重整預覽」的邏輯 */}
      <div className="card row" style={{ gap: 12, alignItems: 'center', marginBottom: 12 }}>
        <span className="cat-card__avatar">
          <CatWithAccessory mood="idle" accessoryId={catAccessoryId} placement="catPage" className="cat-card__avatar-img" />
        </span>
        <div className="stack" style={{ gap: 2 }}>
          <span className="text-sm text-muted">{t('catAccessory.title')}</span>
          <span className="font-bold">
            {catAccessoryId && findAsset(catAccessoryId) ? t(findAsset(catAccessoryId)!.nameKey) : t('catAccessory.none')}
          </span>
          {/* 目前穿戴中,但正式前後分層 overlay 素材(見 data/catAssets.ts)還沒到位時,誠實告知
              使用者黑貓身上暫時看不到這件配件,而不是繼續顯示先前那張浮在黑貓上方的完整圖片 */}
          {catAccessoryId && !hasCatAccessoryOverlayArt(catAccessoryId) && (
            <span className="text-xs text-muted">{t('catAccessory.overlayPending')}</span>
          )}
        </div>
      </div>

      <div className="row wrap" style={{ gap: 6, marginBottom: 12 }}>
        <button type="button" className={`btn btn-sm ${filter === 'all' ? 'btn-primary' : 'btn-secondary'}`} style={{ width: 'auto' }} onClick={() => setFilter('all')}>
          {t('room.category.all')}
        </button>
        {ROOM_CATEGORY_ORDER.map((cat) => (
          <button
            key={cat}
            type="button"
            className={`btn btn-sm ${filter === cat ? 'btn-primary' : 'btn-secondary'}`}
            style={{ width: 'auto' }}
            onClick={() => setFilter(cat)}
          >
            {t(CATEGORY_LABEL_KEY[cat])}
          </button>
        ))}
      </div>

      {items.length === 0 ? (
        <div className="text-sm text-muted">{t('room.inventory.emptyCategory')}</div>
      ) : (
        <div className="row wrap">
          {items.map((def) => {
            const placed = isPlaced(def);
            return (
              <div key={def.id} className="stack" style={{ alignItems: 'center', gap: 4 }}>
                <AssetCard assetId={def.id} name={t(def.nameKey)} />
                <div className="text-xs text-muted">{placed ? t('room.asset.placed') : ''}</div>
                {def.roomCategory === 'catAccessory' ? (
                  // 黑貓配件不進房間,是穿戴在黑貓身上的 overlay,用「穿戴/取消穿戴」而不是「放置/收回」文案
                  catAccessoryId === def.id ? (
                    <>
                      <div className="text-xs text-muted">{t('catAccessory.equipped')}</div>
                      <SecondaryButton style={{ width: 'auto' }} aria-label={t('catAccessory.unequip')} onClick={() => unequipCatAccessory()}>
                        {t('catAccessory.unequip')}
                      </SecondaryButton>
                    </>
                  ) : (
                    <SecondaryButton style={{ width: 'auto' }} aria-label={t('catAccessory.equip')} onClick={() => equipCatAccessory(def.id)}>
                      {t('catAccessory.equip')}
                    </SecondaryButton>
                  )
                ) : placed ? (
                  def.isLockedBackground ? (
                    <div className="text-xs text-muted">{t('room.asset.lockedBackground')}</div>
                  ) : (
                    <SecondaryButton style={{ width: 'auto' }} onClick={() => removeByAssetId(def.id)}>{t('room.asset.recall')}</SecondaryButton>
                  )
                ) : (
                  <SecondaryButton style={{ width: 'auto' }} onClick={() => place(def.id)}>{t('room.asset.place')}</SecondaryButton>
                )}
              </div>
            );
          })}
        </div>
      )}
    </AppScaffold>
  );
}
