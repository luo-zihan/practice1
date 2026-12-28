import type { RoomAssetInstance } from '../types';
import {
  assetEmoji, findAsset, isFreelyPlaceableCategory, sortRoomLayoutForRender, type AssetSizeClass,
} from '../data/roomAssets';
import { buildItemTransformStyle } from '../utils/roomTransform';
import { CatWithAccessory } from './CatImage';
import { AssetImage } from './AssetImage';
import { useI18n } from '../i18n';
import './components.css';

function sizeClassName(sizeClass: AssetSizeClass | undefined): string {
  switch (sizeClass) {
    case 'small': return 'room-canvas__item-visual--small';
    case 'large': return 'room-canvas__item-visual--large';
    default: return 'room-canvas__item-visual--medium';
  }
}

function PointItem({
  item, selected, onSelect, editable,
}: { item: RoomAssetInstance; selected: boolean; onSelect?: (id: string) => void; editable?: boolean }) {
  const def = findAsset(item.assetId);
  const illustrated = def?.visualType === 'illustrated' && !!def.imagePath;
  const visualClass = `room-canvas__item-visual ${sizeClassName(def?.sizeClass)} ${illustrated ? 'room-canvas__item-visual--illustrated' : ''}`;
  const visual = illustrated
    ? <AssetImage assetId={item.assetId} className="room-canvas__item-visual-img" />
    : <span aria-hidden="true">{assetEmoji(item.assetId)}</span>;
  return (
    <div
      className={`room-canvas__item ${selected ? 'room-canvas__item--selected' : ''}`}
      style={{
        left: `${item.x}%`,
        top: `${item.y}%`,
        ...buildItemTransformStyle(item, def?.defaultScale ?? 1),
      }}
    >
      {editable ? (
        <button type="button" className={visualClass} aria-label={def ? undefined : item.assetId} onClick={() => onSelect?.(item.instanceId)}>
          {visual}
        </button>
      ) : (
        <span className={visualClass} aria-hidden="true">{visual}</span>
      )}
    </div>
  );
}

function WallFloorBand({
  item, selected, onSelect, editable,
}: { item: RoomAssetInstance; selected: boolean; onSelect?: (id: string) => void; editable?: boolean }) {
  const def = findAsset(item.assetId);
  const zoneClass = def?.defaultZone === 'wall' ? 'room-canvas__band--wall' : 'room-canvas__band--floor';
  const illustrated = def?.visualType === 'illustrated' && !!def.imagePath;
  // 背景圖以 object-fit: cover 完整鋪滿區域且不變形(既有牆/地板分界本身已是矩形,不需要透明留白);
  // 一般家具/裝飾一律用 object-fit: contain,兩者透過不同 className 分開套用,AssetImage 本身不寫死任一種
  const content = illustrated
    ? <AssetImage assetId={item.assetId} className="room-canvas__band-img" />
    : <span className="room-canvas__band-emoji" aria-hidden="true">{assetEmoji(item.assetId)}</span>;
  // 鎖定背景(目前為 base_wall／base_floor)不可被選取,因此也不會出現方向微調／翻轉／縮放／旋轉／收回控制
  const locked = def?.isLockedBackground ?? false;
  if (editable && !locked) {
    return (
      <button
        type="button"
        className={`room-canvas__band ${zoneClass} ${selected ? 'room-canvas__item--selected' : ''}`}
        onClick={() => onSelect?.(item.instanceId)}
      >
        {content}
      </button>
    );
  }
  return <div className={`room-canvas__band ${zoneClass}`} aria-hidden="true">{content}</div>;
}

/**
 * 地板背景槽位(目前是 base_floor 或 wood_floor):不是 roomLayout 裡的一般 instance,
 * 而是由 roomStore.floorBackgroundId 直接指定要顯示哪個資產。永遠是純展示用的 <div>,
 * 不接 onClick/selected,不進入一般 draggable 家具的 render loop,因此天生就不會出現
 * 選取虛線框、移動/縮放/旋轉/翻轉控制,也不受任何 stackPriority／layer 排序影響。
 * 沿用既有 base_floor 的 .room-canvas__band(--floor) 顯示槽位,只是換一顆 assetId。
 */
function FloorBackground({ assetId }: { assetId: string }) {
  const def = findAsset(assetId);
  const illustrated = def?.visualType === 'illustrated' && !!def.imagePath;
  // floorBandZoom:素材本身不是邊到邊材質(四周留白)時,在 cover 之後額外裁切放大置中的部分,
  // 避免看起來像鋪在地板上的一塊小地毯/家具,詳見 data/roomAssets.ts 的 AssetDefinition.floorBandZoom
  const zoom = def?.floorBandZoom && def.floorBandZoom !== 1 ? def.floorBandZoom : undefined;
  const content = illustrated
    ? <AssetImage assetId={assetId} className="room-canvas__band-img" style={zoom ? { transform: `scale(${zoom})` } : undefined} />
    : <span className="room-canvas__band-emoji" aria-hidden="true">{assetEmoji(assetId)}</span>;
  return <div className="room-canvas__band room-canvas__band--floor" aria-hidden="true">{content}</div>;
}

export function RoomCanvas({
  layout, floorBackgroundId, equippedCatAccessoryId, selectedId, onSelect, editable, onCatTap,
}: {
  layout: RoomAssetInstance[];
  /** 目前選中的地板背景資產 id(來自 roomStore.floorBackgroundId);未提供時退回預設的 base_floor */
  floorBackgroundId?: string;
  /** 目前穿戴中的黑貓配件 id(來自 roomStore.catAccessoryId);未提供或 null 時黑貓不顯示任何配件 overlay */
  equippedCatAccessoryId?: string | null;
  selectedId?: string | null;
  onSelect?: (instanceId: string) => void;
  editable?: boolean;
  onCatTap?: () => void;
}) {
  const { t } = useI18n();
  // 圖層順序:牆面背景→地板背景→(地毯等低優先級裝飾)→一般家具→黑貓→…→選取框。
  // stackPriority 由 AssetDefinition 控制(未設定視為 0),這裡不寫死任何特定 assetId。
  // 地板背景(base_floor／wood_floor)改由 floorBackgroundId 專用槽位決定,不再從 roomLayout 陣列篩選。
  const sorted = sortRoomLayoutForRender(layout);
  const wallBands = sorted.filter((i) => findAsset(i.assetId)?.roomCategory === 'wallFloor' && findAsset(i.assetId)?.defaultZone === 'wall');
  const pointItems = sorted.filter((i) => isFreelyPlaceableCategory(findAsset(i.assetId)?.roomCategory));

  return (
    <div className="room-canvas">
      {/* 明確區分牆面(上半)與地板(下半)兩個區域,就算沒有放任何牆紙/地板主題,底色也看得出分界 */}
      <div className="room-canvas__wall-zone">
        {wallBands.map((item) => (
          <WallFloorBand key={item.instanceId} item={item} selected={selectedId === item.instanceId} onSelect={onSelect} editable={editable} />
        ))}
      </div>
      <div className="room-canvas__floor-zone">
        <FloorBackground assetId={floorBackgroundId ?? 'base_floor'} />
      </div>

      {pointItems.map((item) => (
        <PointItem key={item.instanceId} item={item} selected={selectedId === item.instanceId} onSelect={onSelect} editable={editable} />
      ))}

      {/* 黑貓固定站在地面區域,使用正式素材(cat-idle.png),不是可拖動的 RoomAssetInstance,
          因此不改動既有保存資料結構;非編輯模式下可點擊進入 /room/cat。配件 overlay(如圍巾)
          由 CatWithAccessory 疊加,黑貓原圖完全不動,配件本身一樣不是 RoomAssetInstance,
          不可被拖曳/旋轉/縮放/翻轉,z-index 沿用 .room-canvas__cat 既有的 5,不會被家具遮住 */}
      <div className="room-canvas__cat">
        {onCatTap ? (
          <button type="button" className="room-canvas__cat-btn" onClick={onCatTap} aria-label={t('room.cat')}>
            <CatWithAccessory mood="idle" accessoryId={equippedCatAccessoryId ?? null} placement="roomIdle" className="room-canvas__cat-img" />
          </button>
        ) : (
          <CatWithAccessory mood="idle" accessoryId={equippedCatAccessoryId ?? null} placement="roomIdle" className="room-canvas__cat-img" />
        )}
      </div>
    </div>
  );
}
