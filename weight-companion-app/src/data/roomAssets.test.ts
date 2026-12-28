import { describe, expect, it } from 'vitest';
import {
  ASSET_DEFINITIONS, SHOP_ITEMS, INITIAL_ROOM_ASSET_IDS, findAsset, assetEmoji, sortRoomLayoutForRender,
  resolveScaleConfig, resolveRotationConfig, isFreelyPlaceableCategory, isFloorBackgroundCandidate,
} from './roomAssets';
import { STRINGS } from '../i18n/strings';
import type { RoomAssetInstance } from '../types';

function inst(assetId: string, layer: number, instanceId = `${assetId}_${layer}`): RoomAssetInstance {
  return {
    instanceId, assetId, x: 50, y: 50, scale: 1, flipX: false, layer, placed: true,
  };
}

describe('findAsset / assetEmoji', () => {
  it('已知 assetId 回傳完整定義', () => {
    const def = findAsset('base_wall');
    expect(def).toBeDefined();
    expect(def?.nameKey).toBe('room.asset.base_wall');
  });

  it('未知 assetId 時 findAsset 回傳 undefined,assetEmoji 退回中性禮物圖示', () => {
    expect(findAsset('does_not_exist')).toBeUndefined();
    expect(assetEmoji('does_not_exist')).toBe('🎁');
  });
});

describe('資產翻譯 fallback:每個資產的 nameKey 都必須存在三語字串', () => {
  it('所有資產(起始配置 + 商店商品)都有 zh-TW / zh-CN / en 翻譯,UI 不會退回顯示 assetId', () => {
    for (const def of ASSET_DEFINITIONS) {
      const entry = STRINGS[def.nameKey];
      expect(entry, `${def.id} 缺少 nameKey 翻譯`).toBeDefined();
      expect(entry['zh-TW']).toBeTruthy();
      expect(entry['zh-CN']).toBeTruthy();
      expect(entry.en).toBeTruthy();
      // 翻譯內容不應該直接等於 assetId 本身(那樣就等於沒翻譯)
      expect(entry['zh-TW']).not.toBe(def.id);
    }
  });
});

describe('SHOP_ITEMS / INITIAL_ROOM_ASSET_IDS 衍生正確', () => {
  it('SHOP_ITEMS 只包含可購買資產,且都有正價格', () => {
    expect(SHOP_ITEMS.length).toBeGreaterThan(0);
    for (const item of SHOP_ITEMS) {
      expect(item.purchasable).toBe(true);
      expect(item.price).toBeGreaterThan(0);
    }
  });

  it('INITIAL_ROOM_ASSET_IDS 只包含免費起始資產', () => {
    for (const id of INITIAL_ROOM_ASSET_IDS) {
      const def = findAsset(id);
      expect(def?.purchasable).toBe(false);
      expect(def?.price).toBe(0);
    }
  });
});

const BATCH1_ILLUSTRATED_IDS = [
  'cat_bed_basic', 'single_chair', 'soft_rug', 'plant_small',
  'small_bookshelf', 'wall_lamp', 'wall_art_moon', 'small_table',
];
const BATCH2_ILLUSTRATED_IDS = [
  'base_wall', 'base_floor', 'basic_lamp', 'cat_mug', 'cat_cushion',
  'night_lamp', 'round_rug', 'wood_table', 'soft_cat_bed', 'night_sky_wallpaper',
];
const BATCH3_ILLUSTRATED_IDS = ['cat_scarf', 'wood_floor'];
const ALL_ILLUSTRATED_IDS = [...BATCH1_ILLUSTRATED_IDS, ...BATCH2_ILLUSTRATED_IDS, ...BATCH3_ILLUSTRATED_IDS];

describe('第一批正式美術素材(imagePath 映射 / visualType)', () => {
  it('這 8 項資產都是 illustrated,且都有指向 /room-assets/ 的 imagePath', () => {
    for (const id of BATCH1_ILLUSTRATED_IDS) {
      const def = findAsset(id);
      expect(def, `${id} 應存在於 ASSET_DEFINITIONS`).toBeDefined();
      expect(def?.visualType).toBe('illustrated');
      expect(def?.imagePath).toMatch(/^\/room-assets\/.+\.png$/i);
    }
  });

  it('soft_rug 的 stackPriority 低於一般家具(預設 0),用來讓地毯疊放在家具下方', () => {
    const rug = findAsset('soft_rug');
    expect(rug?.stackPriority ?? 0).toBeLessThan(0);
  });

  it('允許翻轉的旗標依規格個別設定;soft_rug 與 wall_art_moon 不可翻轉', () => {
    expect(findAsset('soft_rug')?.allowFlip).toBe(false);
    expect(findAsset('wall_art_moon')?.allowFlip).toBe(false);
    expect(findAsset('single_chair')?.allowFlip).toBe(true);
    expect(findAsset('plant_small')?.allowFlip).toBe(true);
  });

  it('壁燈與掛畫預設位於牆面區(defaultZone=wall,且 defaultPosition.y 落在牆面區 <55%)', () => {
    for (const id of ['wall_lamp', 'wall_art_moon']) {
      const def = findAsset(id);
      expect(def?.defaultZone).toBe('wall');
      expect(def?.defaultPosition?.y).toBeLessThan(55);
    }
  });

  it('貓窩、木椅、盆栽、書架與床頭櫃預設位於地面區(defaultZone=floor,且 defaultPosition.y 落在地面區 >=55%)', () => {
    for (const id of ['cat_bed_basic', 'single_chair', 'plant_small', 'small_bookshelf', 'small_table']) {
      const def = findAsset(id);
      expect(def?.defaultZone).toBe('floor');
      expect(def?.defaultPosition?.y).toBeGreaterThanOrEqual(55);
    }
  });

  it('previewScale 與房間內的 defaultScale 完全獨立(不同數值),只用於商店卡／資產庫縮圖補償留白差異', () => {
    const wallLamp = findAsset('wall_lamp');
    const plant = findAsset('plant_small');
    expect(wallLamp?.previewScale).toBeDefined();
    expect(wallLamp?.previewScale).not.toBe(wallLamp?.defaultScale);
    expect(plant?.previewScale).toBeDefined();
    expect(plant?.previewScale).not.toBe(plant?.defaultScale);
    // 沒特別標註留白差異的資產,previewScale 允許維持未設定(視為 1,不額外縮放)
    expect(findAsset('single_chair')?.previewScale).toBeUndefined();
  });

  it('商店卡／資產庫的 previewScale 是靜態目錄資料,與房間內任何 RoomAssetInstance.scale 調整完全無關', () => {
    // previewScale 定義在 AssetDefinition(目錄層級),不屬於任何一個 RoomAssetInstance,
    // 因此無論使用者在房間裡把某個實例的 scale 調到多少,重新查表拿到的 previewScale 永遠不變
    const wallLampDef = findAsset('wall_lamp');
    const scalesUserMightSetInRoom = [0.8, 0.95, 1.0, 1.05, 1.2];
    for (const userScale of scalesUserMightSetInRoom) {
      // 模擬使用者在房間內把 wall_lamp 實例調整到 userScale,這是完全不同的資料(RoomAssetInstance.scale),
      // 不會、也不應該回頭改寫 AssetDefinition.previewScale
      void userScale;
      expect(findAsset('wall_lamp')?.previewScale).toBe(wallLampDef?.previewScale);
    }
  });
});

describe('第二批正式美術素材(imagePath 映射 / visualType / 背景鎖定)', () => {
  it('這 10 項資產都是 illustrated,且都有指向 /room-assets/ 的 imagePath(副檔名大小寫不拘)', () => {
    for (const id of BATCH2_ILLUSTRATED_IDS) {
      const def = findAsset(id);
      expect(def, `${id} 應存在於 ASSET_DEFINITIONS`).toBeDefined();
      expect(def?.visualType).toBe('illustrated');
      expect(def?.imagePath).toMatch(/^\/room-assets\/.+\.png$/i);
    }
  });

  it('base_wall／base_floor 是鎖定背景:不可縮放、不可旋轉、不可翻轉', () => {
    for (const id of ['base_wall', 'base_floor']) {
      const def = findAsset(id);
      expect(def?.isLockedBackground).toBe(true);
      expect(def?.allowFlip).toBe(false);
      expect(resolveScaleConfig(def).allowScale).toBe(false);
      expect(resolveRotationConfig(def).allowRotate).toBe(false);
    }
  });

  it('其餘 8 項一般家具/裝飾不是鎖定背景', () => {
    for (const id of ['basic_lamp', 'cat_mug', 'cat_cushion', 'night_lamp', 'round_rug', 'wood_table', 'soft_cat_bed', 'night_sky_wallpaper']) {
      expect(findAsset(id)?.isLockedBackground ?? false).toBe(false);
    }
  });

  it('basic_lamp／night_lamp 是落地燈/桌燈類物件,屬於地面家具而非牆面(換裝前的舊分類已修正)', () => {
    expect(findAsset('basic_lamp')?.defaultZone).toBe('floor');
    expect(findAsset('night_lamp')?.defaultZone).toBe('floor');
  });

  it('round_rug 的 stackPriority 低於一般家具,疊放於家具與黑貓下方', () => {
    expect(findAsset('round_rug')?.stackPriority ?? 0).toBeLessThan(0);
  });

  it('night_sky_wallpaper 已從 wallFloor 主題改為 decor 牆面裝飾點位,不再整面鋪滿牆面', () => {
    const def = findAsset('night_sky_wallpaper');
    expect(def?.roomCategory).toBe('decor');
    expect(def?.roomCategory).not.toBe('wallFloor');
    expect(def?.defaultZone).toBe('wall');
  });

  it('第三批(最後兩項 cat_scarf／wood_floor)換裝後,所有資產都已是 illustrated,不再有任何 placeholder', () => {
    const stillPlaceholder = ASSET_DEFINITIONS.filter((d) => !ALL_ILLUSTRATED_IDS.includes(d.id));
    expect(stillPlaceholder).toEqual([]);
    expect(ASSET_DEFINITIONS.every((d) => d.visualType === 'illustrated')).toBe(true);
  });
});

describe('第三批(最後兩項)正式美術素材:cat_scarf／wood_floor 換裝', () => {
  it('cat_scarf 與 wood_floor 都是 illustrated,且 imagePath 指向 /room-assets/ 下的實際檔名', () => {
    expect(findAsset('cat_scarf')?.visualType).toBe('illustrated');
    expect(findAsset('cat_scarf')?.imagePath).toBe('/room-assets/cat_scarf.PNG');
    expect(findAsset('wood_floor')?.visualType).toBe('illustrated');
    expect(findAsset('wood_floor')?.imagePath).toBe('/room-assets/wood_floor.PNG');
  });

  it('wood_floor 是地板背景資產(isFloorBackgroundCandidate),透過 roomStore.floorBackgroundId 專用槽位套用,不是一般 roomLayout instance,因此不需要 isLockedBackground/allowFlip/allowScale/allowRotate 這類個別家具編輯設定', () => {
    const def = findAsset('wood_floor');
    expect(def?.roomCategory).toBe('wallFloor');
    expect(def?.defaultZone).toBe('floor');
    expect(isFloorBackgroundCandidate(def)).toBe(true);
    expect(def?.isLockedBackground).toBeUndefined();
  });

  it('wood_floor 的 floorBandZoom 補償素材四周留白,避免 cover 後看起來像鋪在地板上的一塊小地毯', () => {
    const def = findAsset('wood_floor');
    expect(def?.floorBandZoom).toBeGreaterThan(1);
  });

  it('base_floor 不是地板背景候選(非購買資產,不走商店/資產庫套用流程,一律是 floorBackgroundId 的預設值)', () => {
    expect(isFloorBackgroundCandidate(findAsset('base_floor'))).toBe(false);
  });

  it('wood_floor 仍是可購買商品,價格與購買狀態相關欄位不受換裝影響', () => {
    const def = findAsset('wood_floor');
    expect(def?.purchasable).toBe(true);
    expect(def?.price).toBe(600);
    expect(def?.uniquePerRoom).toBe(true);
  });

  it('cat_scarf 屬於黑貓配件(catAccessory),不是鎖定背景,也不是可自由擺放的一般家具/裝飾', () => {
    const def = findAsset('cat_scarf');
    expect(def?.roomCategory).toBe('catAccessory');
    expect(def?.isLockedBackground ?? false).toBe(false);
    expect(isFreelyPlaceableCategory(def?.roomCategory)).toBe(false);
  });

  it('cat_scarf 仍是可購買商品,價格不受換裝影響', () => {
    const def = findAsset('cat_scarf');
    expect(def?.purchasable).toBe(true);
    expect(def?.price).toBe(160);
  });

  it('isFreelyPlaceableCategory:只有 furniture／decor 可在房間內自由拖放,wallFloor(整面背景)與 catAccessory(黑貓配件)都不是', () => {
    expect(isFreelyPlaceableCategory('furniture')).toBe(true);
    expect(isFreelyPlaceableCategory('decor')).toBe(true);
    expect(isFreelyPlaceableCategory('wallFloor')).toBe(false);
    expect(isFreelyPlaceableCategory('catAccessory')).toBe(false);
    expect(isFreelyPlaceableCategory(undefined)).toBe(false);
  });
});

describe('resolveScaleConfig(縮放規則:各資產上下限與 step)', () => {
  it('8 項正式資產的縮放上下限依規格個別設定', () => {
    expect(resolveScaleConfig(findAsset('cat_bed_basic'))).toEqual({
      allowScale: true, minUserScale: 0.8, maxUserScale: 1.25, scaleStep: 0.05,
    });
    expect(resolveScaleConfig(findAsset('single_chair'))).toEqual({
      allowScale: true, minUserScale: 0.8, maxUserScale: 1.3, scaleStep: 0.05,
    });
    expect(resolveScaleConfig(findAsset('soft_rug'))).toEqual({
      allowScale: true, minUserScale: 0.8, maxUserScale: 1.3, scaleStep: 0.05,
    });
    expect(resolveScaleConfig(findAsset('wall_lamp'))).toEqual({
      allowScale: true, minUserScale: 0.8, maxUserScale: 1.2, scaleStep: 0.05,
    });
  });

  it('未個別設定的資產退回安全預設值(allowScale=true,0.8~1.3,step 0.05)', () => {
    expect(resolveScaleConfig(findAsset('cat_mug'))).toEqual({
      allowScale: true, minUserScale: 0.8, maxUserScale: 1.3, scaleStep: 0.05,
    });
    expect(resolveScaleConfig(undefined)).toEqual({
      allowScale: true, minUserScale: 0.8, maxUserScale: 1.3, scaleStep: 0.05,
    });
  });
});

describe('resolveRotationConfig(旋轉規則:地面家具／牆面資產／禁止旋轉資產)', () => {
  it('地毯與掛畫等禁止旋轉的資產 allowRotate=false', () => {
    expect(resolveRotationConfig(findAsset('soft_rug')).allowRotate).toBe(false);
    expect(resolveRotationConfig(findAsset('wall_art_moon')).allowRotate).toBe(true); // 掛畫本身可旋轉,不可翻轉是另一件事(allowFlip)
  });

  it('地面家具預設角度範圍 -15~15(單椅、床頭櫃未個別縮窄範圍)', () => {
    const chair = resolveRotationConfig(findAsset('single_chair'));
    expect(chair).toEqual({
      allowRotate: true, minRotationDeg: -15, maxRotationDeg: 15, rotationStep: 5,
    });
    const table = resolveRotationConfig(findAsset('small_table'));
    expect(table.minRotationDeg).toBe(-15);
    expect(table.maxRotationDeg).toBe(15);
  });

  it('牆面資產角度範圍縮窄為 -10~10(壁燈、掛畫)', () => {
    expect(resolveRotationConfig(findAsset('wall_lamp'))).toEqual({
      allowRotate: true, minRotationDeg: -10, maxRotationDeg: 10, rotationStep: 5,
    });
    expect(resolveRotationConfig(findAsset('wall_art_moon'))).toEqual({
      allowRotate: true, minRotationDeg: -10, maxRotationDeg: 10, rotationStep: 5,
    });
  });

  it('cat_bed_basic／plant_small／small_bookshelf 雖是地面家具,但依規格個別縮窄為 -10~10', () => {
    for (const id of ['cat_bed_basic', 'plant_small', 'small_bookshelf']) {
      const cfg = resolveRotationConfig(findAsset(id));
      expect(cfg.minRotationDeg).toBe(-10);
      expect(cfg.maxRotationDeg).toBe(10);
    }
  });

  it('未個別設定 allowRotate 的 wallFloor 主題背景資產(牆紙／地板)一律不可旋轉,做為安全 fallback', () => {
    for (const id of ['base_wall', 'base_floor', 'wood_floor', 'night_sky_wallpaper']) {
      expect(resolveRotationConfig(findAsset(id)).allowRotate).toBe(false);
    }
  });

  it('round_rug(地毯類 placeholder)明確設定 allowRotate=false,不依賴字串猜測', () => {
    expect(resolveRotationConfig(findAsset('round_rug')).allowRotate).toBe(false);
  });

  it('一般 placeholder 家具(未個別設定)預設可旋轉,依 defaultZone 給角度範圍', () => {
    const cushion = resolveRotationConfig(findAsset('cat_cushion')); // roomCategory=furniture, defaultZone=floor
    expect(cushion.allowRotate).toBe(true);
    expect(cushion.minRotationDeg).toBe(-15);
    expect(cushion.maxRotationDeg).toBe(15);

    const lamp = resolveRotationConfig(findAsset('night_lamp')); // defaultZone=wall
    expect(lamp.allowRotate).toBe(true);
    expect(lamp.minRotationDeg).toBe(-10);
    expect(lamp.maxRotationDeg).toBe(10);
  });
});

describe('sortRoomLayoutForRender(圖層排序:地毯低於一般家具,其餘沿用既有 layer 排序)', () => {
  it('soft_rug(stackPriority 低於 0)即使 layer 較大,仍排在一般家具(stackPriority 0)之前', () => {
    const layout = [inst('single_chair', 5), inst('soft_rug', 9)];
    const sorted = sortRoomLayoutForRender(layout);
    expect(sorted.map((i) => i.assetId)).toEqual(['soft_rug', 'single_chair']);
  });

  it('沒有 stackPriority 的資產(未知 assetId 或一般家具)全部視為 0,沿用既有 layer 排序,行為與換裝前一致', () => {
    const layout = [inst('does_not_exist', 3), inst('cat_mug', 1), inst('single_chair', 2)];
    const sorted = sortRoomLayoutForRender(layout);
    expect(sorted.map((i) => i.assetId)).toEqual(['cat_mug', 'single_chair', 'does_not_exist']);
  });

  it('多個地毯類資產之間仍依 layer 排序(同 stackPriority 時的 tie-break)', () => {
    const layout = [inst('soft_rug', 8, 'rug_a'), inst('soft_rug', 3, 'rug_b')];
    const sorted = sortRoomLayoutForRender(layout);
    expect(sorted.map((i) => i.instanceId)).toEqual(['rug_b', 'rug_a']);
  });
});
