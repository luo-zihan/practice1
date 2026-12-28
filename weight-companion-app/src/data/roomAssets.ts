import type { RoomAssetInstance } from '../types';

/**
 * 集中式房間資產目錄。UI 一律透過這裡的 nameKey 顯示翻譯後名稱,不得直接顯示 assetId
 * (assetId 只在資料層/保存/程式邏輯內部使用)。所有資產目前都已經是 visualType: 'illustrated'
 * (最後兩項 cat_scarf／wood_floor 已在本批換上正式圖片);'placeholder' 型別繼續保留給未來新增
 * 資產在美術到位前使用,顯示邏輯(AssetImage／WallFloorBand)兩種 visualType 都原生支援,
 * 屆時只要把 visualType 改成 'illustrated' 並提供圖片路徑就能無痛換裝,不必動到其他頁面。
 */

export type AssetVisualType = 'placeholder' | 'illustrated';
/** small=小型裝飾、medium=一般家具、large=大型家具、surface=牆紙／地板這類鋪滿整個區域的主題 */
export type AssetSizeClass = 'small' | 'medium' | 'large' | 'surface';
export type AssetZone = 'wall' | 'floor';
export type RoomCategory = 'furniture' | 'decor' | 'wallFloor' | 'catAccessory';

export interface AssetDefinition {
  id: string;
  nameKey: string;
  emoji: string;
  visualType: AssetVisualType;
  sizeClass: AssetSizeClass;
  /** 相對縮放倍率,配合 sizeClass 的基準尺寸使用,不是靠 emoji 字級決定外觀大小 */
  defaultScale: number;
  defaultZone: AssetZone;
  roomCategory: RoomCategory;
  /** true = 房間裡最多同時存在一個(目前 inventory 只記錄擁有與否、沒有數量,所有資產預設都是這樣) */
  uniquePerRoom: boolean;
  purchasable: boolean;
  /** 非購買資產(起始配置)固定為 0 */
  price: number;
  /** 正式美術素材路徑(public/ 下的絕對路徑)。未提供時 visualType 一律視為 placeholder,沿用 emoji 顯示 */
  imagePath?: string;
  /** 首次放入房間時的預設座標(%)。未提供時沿用既有 defaultPositionForZone 錯開邏輯,舊資產完全不受影響 */
  defaultPosition?: { x: number; y: number };
  /** 是否允許翻轉;未提供時視為 true(維持既有「一律可翻轉」行為) */
  allowFlip?: boolean;
  /** 疊放優先權,數字越小畫面上越靠下層,同層再依 RoomAssetInstance.layer 排序;未提供時視為 0(維持既有排序) */
  stackPriority?: number;
  /**
   * 商店卡／資產庫縮圖專用的獨立縮放倍率,與房間內代表真實相對大小的 defaultScale 完全分開、互不影響。
   * 只用來補償裁切後仍殘留的留白差異,讓縮圖視覺上大小一致;未提供時視為 1(不額外縮放)。
   */
  previewScale?: number;

  // ── 使用者房間內縮放／旋轉的個別設定(全部選填,未設定時由 resolveScaleConfig／resolveRotationConfig 給安全預設值)──
  /** 是否允許使用者在房間內調整縮放;未提供時視為 true */
  allowScale?: boolean;
  /** 使用者縮放倍率下限;未提供時視為 0.8 */
  minUserScale?: number;
  /** 使用者縮放倍率上限;未提供時視為 1.3 */
  maxUserScale?: number;
  /** 每次放大／縮小的間距;未提供時視為 0.05 */
  scaleStep?: number;
  /** 是否允許使用者在房間內小角度旋轉;未提供時依 roomCategory 判定(wallFloor 主題背景類一律不可旋轉,其餘可) */
  allowRotate?: boolean;
  /** 每次旋轉的角度間距;未提供時視為 5 */
  rotationStep?: number;
  /** 旋轉角度下限;未提供時依 defaultZone 判定(wall=-10,floor=-15) */
  minRotationDeg?: number;
  /** 旋轉角度上限;未提供時依 defaultZone 判定(wall=10,floor=15) */
  maxRotationDeg?: number;
  /**
   * true = 房間基礎背景(目前僅 base_wall／base_floor)。這類資產不是一般家具:
   * 不可透過一般「收回」操作移除、不顯示方向微調／翻轉／縮放／旋轉控制,編輯模式下也不可被選取。
   * 未提供時視為 false(一般資產)。
   */
  isLockedBackground?: boolean;
  /**
   * 地板背景圖在 WallFloorBand 用 object-fit: cover 鋪滿地板區後,若素材本身不是邊到邊的無縫材質貼圖
   * (而是像 wood_floor 這種畫在透明畫布中央、四周留白的立體透視「一塊地板」美術),cover 只會等比例
   * 撐滿寬或高其中一邊,四周仍會露出透明留白,看起來像蓋在地板上的一塊小地毯而不是地板本身。
   * 這個倍率會在 cover 之後再對圖片套一次以自身中心點為準的 CSS scale,把留白裁掉,只留中央的木紋
   * 部分鋪滿整個地板區——是「cover 之後的額外裁切放大」,只影響地板背景這個共用槽位,不影響其他任何
   * 家具/裝飾用 previewScale 或房間內 defaultScale 的邏輯。未提供時視為 1(不額外處理,如 base_floor
   * 本身就已經是邊到邊的材質,不需要這個倍率)。
   */
  floorBandZoom?: number;
}

export interface ScaleConfig {
  allowScale: boolean;
  minUserScale: number;
  maxUserScale: number;
  scaleStep: number;
}

export interface RotationConfig {
  allowRotate: boolean;
  minRotationDeg: number;
  maxRotationDeg: number;
  rotationStep: number;
}

export const ASSET_DEFINITIONS: AssetDefinition[] = [
  // 起始配置(免費、不可購買)
  {
    id: 'base_wall', nameKey: 'room.asset.base_wall', emoji: '🧱', visualType: 'illustrated', sizeClass: 'surface', defaultScale: 1, defaultZone: 'wall', roomCategory: 'wallFloor', uniquePerRoom: true, purchasable: false, price: 0,
    imagePath: '/room-assets/base-wall.png', allowFlip: false, allowScale: false, allowRotate: false, isLockedBackground: true,
  },
  {
    id: 'base_floor', nameKey: 'room.asset.base_floor', emoji: '⬜', visualType: 'illustrated', sizeClass: 'surface', defaultScale: 1, defaultZone: 'floor', roomCategory: 'wallFloor', uniquePerRoom: true, purchasable: false, price: 0,
    imagePath: '/room-assets/base-floor.PNG', allowFlip: false, allowScale: false, allowRotate: false, isLockedBackground: true,
  },
  {
    id: 'cat_bed_basic', nameKey: 'room.asset.cat_bed_basic', emoji: '🧺', visualType: 'illustrated', sizeClass: 'large', defaultScale: 1.46, defaultZone: 'floor', roomCategory: 'furniture', uniquePerRoom: true, purchasable: false, price: 0,
    imagePath: '/room-assets/cat-bed-basic.png', defaultPosition: { x: 78, y: 76 }, allowFlip: true,
    allowScale: true, minUserScale: 0.8, maxUserScale: 1.25, allowRotate: true, minRotationDeg: -10, maxRotationDeg: 10,
  },
  {
    id: 'small_table', nameKey: 'room.asset.small_table', emoji: '🪑', visualType: 'illustrated', sizeClass: 'medium', defaultScale: 1.07, defaultZone: 'floor', roomCategory: 'furniture', uniquePerRoom: true, purchasable: false, price: 0,
    imagePath: '/room-assets/small-table.png', defaultPosition: { x: 55, y: 60 }, allowFlip: true,
    allowScale: true, minUserScale: 0.8, maxUserScale: 1.3, allowRotate: true, minRotationDeg: -15, maxRotationDeg: 15,
  },
  {
    id: 'basic_lamp', nameKey: 'room.asset.basic_lamp', emoji: '💡', visualType: 'illustrated', sizeClass: 'large', defaultScale: 1.16, defaultZone: 'floor', roomCategory: 'furniture', uniquePerRoom: true, purchasable: false, price: 0,
    imagePath: '/room-assets/basic-lamp.PNG', defaultPosition: { x: 8, y: 78 }, allowFlip: true, previewScale: 1.1,
    allowScale: true, minUserScale: 0.8, maxUserScale: 1.25, allowRotate: true, minRotationDeg: -10, maxRotationDeg: 10, rotationStep: 5,
  },

  // 商店商品(可購買)
  {
    id: 'plant_small', nameKey: 'shop.plant_small', emoji: '🪴', visualType: 'illustrated', sizeClass: 'small', defaultScale: 1.41, defaultZone: 'floor', roomCategory: 'decor', uniquePerRoom: true, purchasable: true, price: 90,
    imagePath: '/room-assets/plant-small_transparent.png', defaultPosition: { x: 90, y: 60 }, allowFlip: true, previewScale: 1.05,
    allowScale: true, minUserScale: 0.8, maxUserScale: 1.3, allowRotate: true, minRotationDeg: -10, maxRotationDeg: 10,
  },
  {
    id: 'cat_mug', nameKey: 'shop.cat_mug', emoji: '☕', visualType: 'illustrated', sizeClass: 'small', defaultScale: 0.79, defaultZone: 'floor', roomCategory: 'decor', uniquePerRoom: true, purchasable: true, price: 100,
    imagePath: '/room-assets/cat-mug.PNG', defaultPosition: { x: 74, y: 56 }, allowFlip: true,
    allowScale: true, minUserScale: 0.8, maxUserScale: 1.3, allowRotate: true, minRotationDeg: -15, maxRotationDeg: 15, rotationStep: 5,
  },
  {
    id: 'cat_cushion', nameKey: 'shop.cat_cushion', emoji: '🛋️', visualType: 'illustrated', sizeClass: 'medium', defaultScale: 1.11, defaultZone: 'floor', roomCategory: 'decor', uniquePerRoom: true, purchasable: true, price: 120,
    imagePath: '/room-assets/cat-cushion.PNG', defaultPosition: { x: 40, y: 82 }, allowFlip: true,
    allowScale: true, minUserScale: 0.8, maxUserScale: 1.3, allowRotate: true, minRotationDeg: -15, maxRotationDeg: 15, rotationStep: 5,
  },
  {
    id: 'cat_scarf', nameKey: 'shop.cat_scarf', emoji: '🧣', visualType: 'illustrated', sizeClass: 'small', defaultScale: 0.6, defaultZone: 'floor', roomCategory: 'catAccessory', uniquePerRoom: true, purchasable: true, price: 160,
    imagePath: '/room-assets/cat_scarf.PNG',
  },
  {
    id: 'night_lamp', nameKey: 'shop.night_lamp', emoji: '🪔', visualType: 'illustrated', sizeClass: 'medium', defaultScale: 0.83, defaultZone: 'floor', roomCategory: 'decor', uniquePerRoom: true, purchasable: true, price: 200,
    imagePath: '/room-assets/night-lamp.PNG', defaultPosition: { x: 88, y: 82 }, allowFlip: true,
    allowScale: true, minUserScale: 0.8, maxUserScale: 1.25, allowRotate: true, minRotationDeg: -10, maxRotationDeg: 10, rotationStep: 5,
  },
  {
    id: 'round_rug', nameKey: 'shop.round_rug', emoji: '⭕', visualType: 'illustrated', sizeClass: 'large', defaultScale: 1.9, defaultZone: 'floor', roomCategory: 'decor', uniquePerRoom: true, purchasable: true, price: 240,
    imagePath: '/room-assets/round-rug.PNG', defaultPosition: { x: 25, y: 78 }, allowFlip: false, stackPriority: -1,
    allowScale: true, minUserScale: 0.8, maxUserScale: 1.35, allowRotate: false,
  },
  {
    id: 'wood_table', nameKey: 'shop.wood_table', emoji: '🪵', visualType: 'illustrated', sizeClass: 'large', defaultScale: 1.11, defaultZone: 'floor', roomCategory: 'furniture', uniquePerRoom: true, purchasable: true, price: 260,
    imagePath: '/room-assets/wood-table.PNG', defaultPosition: { x: 68, y: 62 }, allowFlip: true,
    allowScale: true, minUserScale: 0.8, maxUserScale: 1.3, allowRotate: true, minRotationDeg: -15, maxRotationDeg: 15, rotationStep: 5,
  },
  {
    id: 'single_chair', nameKey: 'shop.single_chair', emoji: '🪑', visualType: 'illustrated', sizeClass: 'medium', defaultScale: 1.17, defaultZone: 'floor', roomCategory: 'furniture', uniquePerRoom: true, purchasable: true, price: 280,
    imagePath: '/room-assets/single-chair_transparent.png', defaultPosition: { x: 30, y: 72 }, allowFlip: true,
    allowScale: true, minUserScale: 0.8, maxUserScale: 1.3, allowRotate: true, minRotationDeg: -15, maxRotationDeg: 15,
  },
  {
    id: 'small_bookshelf', nameKey: 'shop.small_bookshelf', emoji: '📚', visualType: 'illustrated', sizeClass: 'large', defaultScale: 1.15, defaultZone: 'floor', roomCategory: 'furniture', uniquePerRoom: true, purchasable: true, price: 420,
    imagePath: '/room-assets/small-bookshelf-artguru.png', defaultPosition: { x: 12, y: 56 }, allowFlip: true,
    allowScale: true, minUserScale: 0.8, maxUserScale: 1.25, allowRotate: true, minRotationDeg: -10, maxRotationDeg: 10,
  },
  {
    id: 'soft_cat_bed', nameKey: 'shop.soft_cat_bed', emoji: '🛏️', visualType: 'illustrated', sizeClass: 'large', defaultScale: 1.3, defaultZone: 'floor', roomCategory: 'furniture', uniquePerRoom: true, purchasable: true, price: 480,
    imagePath: '/room-assets/soft-cat-bed.PNG', defaultPosition: { x: 60, y: 84 }, allowFlip: true,
    allowScale: true, minUserScale: 0.8, maxUserScale: 1.25, allowRotate: true, minRotationDeg: -10, maxRotationDeg: 10, rotationStep: 5,
  },
  {
    // wood_floor 是「地板背景」而不是一般家具/裝飾:透過 roomStore.floorBackgroundId 這個專用槽位套用,
    // 完全不進入 roomLayout 的一般 draggable instance 陣列,因此不需要(也不會用到)allowFlip/allowScale/
    // allowRotate/isLockedBackground 這類個別家具編輯設定——它從架構上就不可能被選取或搬動。
    // floorBandZoom 補償素材本身四周留白,詳見 AssetDefinition.floorBandZoom 的說明。
    id: 'wood_floor', nameKey: 'shop.wood_floor', emoji: '🟫', visualType: 'illustrated', sizeClass: 'surface', defaultScale: 1, defaultZone: 'floor', roomCategory: 'wallFloor', uniquePerRoom: true, purchasable: true, price: 600,
    imagePath: '/room-assets/wood_floor.PNG', floorBandZoom: 2.4,
  },
  // night_sky_wallpaper 實際素材是「窗景」而非整面牆紙,category 由 wallFloor 改為 decor(牆面裝飾點位),
  // 保留原 assetId/imagePath 語意入口,舊房間中已放置的實例會在下次渲染時自動依此改走 PointItem 而非整面 band,
  // 不需要、也沒有另外做資料 migration(見完成回報「七、月夜窗景 category migration」)
  {
    id: 'night_sky_wallpaper', nameKey: 'shop.night_sky_wallpaper', emoji: '🌌', visualType: 'illustrated', sizeClass: 'large', defaultScale: 2.19, defaultZone: 'wall', roomCategory: 'decor', uniquePerRoom: true, purchasable: true, price: 650,
    imagePath: '/room-assets/night-sky-wallpaper.PNG', defaultPosition: { x: 50, y: 20 }, allowFlip: false,
    allowScale: true, minUserScale: 0.8, maxUserScale: 1.2, allowRotate: false,
  },

  // 第一批正式家具素材(soft_rug / wall_lamp / wall_art_moon 為本批新增的商店品項)
  {
    id: 'soft_rug', nameKey: 'shop.soft_rug', emoji: '🟪', visualType: 'illustrated', sizeClass: 'large', defaultScale: 1.95, defaultZone: 'floor', roomCategory: 'decor', uniquePerRoom: true, purchasable: true, price: 220,
    imagePath: '/room-assets/soft-rug-artguru.png', defaultPosition: { x: 50, y: 80 }, allowFlip: false, stackPriority: -1,
    allowScale: true, minUserScale: 0.8, maxUserScale: 1.3, allowRotate: false,
  },
  {
    id: 'wall_lamp', nameKey: 'shop.wall_lamp', emoji: '🏮', visualType: 'illustrated', sizeClass: 'small', defaultScale: 0.9, defaultZone: 'wall', roomCategory: 'decor', uniquePerRoom: true, purchasable: true, price: 180,
    imagePath: '/room-assets/wall-lamp_transparent.png', defaultPosition: { x: 78, y: 15 }, allowFlip: true, previewScale: 1.12,
    allowScale: true, minUserScale: 0.8, maxUserScale: 1.2, allowRotate: true, minRotationDeg: -10, maxRotationDeg: 10,
  },
  {
    id: 'wall_art_moon', nameKey: 'shop.wall_art_moon', emoji: '🖼️', visualType: 'illustrated', sizeClass: 'medium', defaultScale: 0.84, defaultZone: 'wall', roomCategory: 'decor', uniquePerRoom: true, purchasable: true, price: 240,
    imagePath: '/room-assets/wall-art-moon-artguru.png', defaultPosition: { x: 25, y: 16 }, allowFlip: false,
    allowScale: true, minUserScale: 0.8, maxUserScale: 1.25, allowRotate: true, minRotationDeg: -10, maxRotationDeg: 10,
  },
];

export function findAsset(id: string): AssetDefinition | undefined {
  return ASSET_DEFINITIONS.find((a) => a.id === id);
}

/** 找不到定義時(理論上不會發生)退回中性禮物圖示,不影響畫面顯示 */
export function assetEmoji(id: string): string {
  return findAsset(id)?.emoji ?? '🎁';
}

export const SHOP_ITEMS = ASSET_DEFINITIONS.filter((a) => a.purchasable);
export const INITIAL_ROOM_ASSET_IDS = ASSET_DEFINITIONS.filter((a) => !a.purchasable).map((a) => a.id);

export const ROOM_CATEGORY_ORDER: RoomCategory[] = ['furniture', 'decor', 'wallFloor', 'catAccessory'];

/**
 * 房間畫布裡「可自由拖放的一般家具/裝飾」只有 furniture／decor 兩類:
 * wallFloor 是整面鋪滿的牆紙/地板背景(走 WallFloorBand,不適用點狀自由擺放),
 * catAccessory(黑貓配件,如 cat_scarf)尚未有房間內展示位置——是穿戴在黑貓身上的配件,
 * 之後會透過 catAccessoryId 接上黑貓 overlay,不應該被當成一般家具塞進 roomLayout 自由擺放。
 */
export function isFreelyPlaceableCategory(category: RoomCategory | undefined): boolean {
  return category === 'furniture' || category === 'decor';
}

/**
 * 可購買、可切換的「地板背景」資產(目前只有 wood_floor)。這類資產透過 roomStore.floorBackgroundId
 * 這個專用槽位套用/切換,不進入 roomLayout 的一般 draggable instance 陣列——base_floor 雖然也是
 * defaultZone==='floor' 的 wallFloor 資產,但它是非購買的起始配置(一律是 floorBackgroundId 的預設值,
 * 從來不需要、也不能透過商店/資產庫的「放置」流程套用),purchasable 條件已把它排除在外。
 */
export function isFloorBackgroundCandidate(def: AssetDefinition | undefined): boolean {
  return !!def && def.roomCategory === 'wallFloor' && def.defaultZone === 'floor' && def.purchasable;
}

/**
 * 縮放設定一律有安全預設值,不需要資產個別指定也能正常運作。
 * allowScale 預設 true——尚未個別設定的資產(如尚未接入正式美術的 placeholder)一樣可以縮放。
 */
export function resolveScaleConfig(def: AssetDefinition | undefined): ScaleConfig {
  return {
    allowScale: def?.allowScale ?? true,
    minUserScale: def?.minUserScale ?? 0.8,
    maxUserScale: def?.maxUserScale ?? 1.3,
    scaleStep: def?.scaleStep ?? 0.05,
  };
}

/**
 * 旋轉設定的 fallback 依 category 判定:
 * - 資產有明確設定 allowRotate 時一律以該設定為準(本批 8 項正式資產與 round_rug 皆已個別設定)。
 * - 未設定時,wallFloor(牆紙/地板/整體背景主題)一律視為不可旋轉,其餘預設可旋轉。
 * 角度上下限未個別設定時,依 defaultZone 給預設範圍(牆面 ±10、地面 ±15),對應規格書的地面/牆面預設值。
 */
export function resolveRotationConfig(def: AssetDefinition | undefined): RotationConfig {
  const isWallFloorTheme = def?.roomCategory === 'wallFloor';
  const allowRotate = def?.allowRotate ?? !isWallFloorTheme;
  const zoneDefaultRange = def?.defaultZone === 'wall' ? 10 : 15;
  return {
    allowRotate,
    minRotationDeg: def?.minRotationDeg ?? -zoneDefaultRange,
    maxRotationDeg: def?.maxRotationDeg ?? zoneDefaultRange,
    rotationStep: def?.rotationStep ?? 5,
  };
}

/**
 * 依 AssetDefinition.stackPriority 決定房間內物件的疊放順序(數字越小越靠下層),
 * 同優先權時再依 RoomAssetInstance.layer(使用者透過上移／下移調整的順序)排序。
 * 未設定 stackPriority 的資產一律視為 0,因此既有資產的排序結果與純用 layer 排序時完全一致。
 */
export function sortRoomLayoutForRender(layout: RoomAssetInstance[]): RoomAssetInstance[] {
  return [...layout].sort((a, b) => {
    const priorityDiff = (findAsset(a.assetId)?.stackPriority ?? 0) - (findAsset(b.assetId)?.stackPriority ?? 0);
    return priorityDiff !== 0 ? priorityDiff : a.layer - b.layer;
  });
}
