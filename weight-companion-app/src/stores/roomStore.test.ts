import { beforeEach, describe, expect, it } from 'vitest';
import {
  useRoomStore, defaultPositionForZone, normalizeRoomLayout, ensureBackgroundAssets, migrateFloorBackground,
  sanitizeEquippedAccessory,
} from './roomStore';
import { findAsset } from '../data/roomAssets';

beforeEach(() => {
  useRoomStore.getState().resetAll();
});

describe('defaultPositionForZone', () => {
  it('牆面區域的預設 y 在畫布上半部,地板區域在下半部', () => {
    const wall = defaultPositionForZone('wall', 0);
    const floor = defaultPositionForZone('floor', 0);
    expect(wall.y).toBeLessThan(50);
    expect(floor.y).toBeGreaterThan(50);
  });

  it('不預設漂浮在正中央(50,50)', () => {
    const pos = defaultPositionForZone('floor', 0);
    expect(pos.x === 50 && pos.y === 50).toBe(false);
  });
});

describe('placeAsset 去重(Inventory 依 assetId 去重、不可重複產生副本)', () => {
  it('inventory 中已擁有但尚未放置的資產可以成功放入房間一次', () => {
    useRoomStore.setState((s) => ({ inventory: [...s.inventory, 'plant_small'] }));
    const ok = useRoomStore.getState().placeAsset('plant_small');
    expect(ok).toBe(true);
    expect(useRoomStore.getState().roomLayout.filter((r) => r.assetId === 'plant_small')).toHaveLength(1);
  });

  it('同一個 assetId 重複呼叫 placeAsset 不會產生第二個副本', () => {
    useRoomStore.setState((s) => ({ inventory: [...s.inventory, 'plant_small'] }));
    useRoomStore.getState().placeAsset('plant_small');
    const secondOk = useRoomStore.getState().placeAsset('plant_small');
    expect(secondOk).toBe(false);
    expect(useRoomStore.getState().roomLayout.filter((r) => r.assetId === 'plant_small')).toHaveLength(1);
  });

  it('收回(removeByAssetId)後可以重新放入一次', () => {
    useRoomStore.setState((s) => ({ inventory: [...s.inventory, 'plant_small'] }));
    useRoomStore.getState().placeAsset('plant_small');
    useRoomStore.getState().removeByAssetId('plant_small');
    expect(useRoomStore.getState().roomLayout.filter((r) => r.assetId === 'plant_small')).toHaveLength(0);
    const ok = useRoomStore.getState().placeAsset('plant_small');
    expect(ok).toBe(true);
    expect(useRoomStore.getState().roomLayout.filter((r) => r.assetId === 'plant_small')).toHaveLength(1);
  });
});

describe('placeAsset 拒絕黑貓配件(catAccessory 尚無房間內自由擺放位置,見 isFreelyPlaceableCategory)', () => {
  it('cat_scarf 不會被 placeAsset 放進 roomLayout,回傳 false', () => {
    useRoomStore.setState((s) => ({ inventory: [...s.inventory, 'cat_scarf'] }));
    const ok = useRoomStore.getState().placeAsset('cat_scarf');
    expect(ok).toBe(false);
    expect(useRoomStore.getState().roomLayout.some((r) => r.assetId === 'cat_scarf')).toBe(false);
  });
});

describe('地板背景專用槽位(floorBackgroundId):wood_floor 不進入一般 roomLayout instance', () => {
  it('預設 floorBackgroundId 是 base_floor', () => {
    expect(useRoomStore.getState().floorBackgroundId).toBe('base_floor');
  });

  it('placeAsset("wood_floor") 改寫 floorBackgroundId,不會在 roomLayout 產生一般 instance', () => {
    useRoomStore.setState((s) => ({ inventory: [...s.inventory, 'wood_floor'] }));
    const ok = useRoomStore.getState().placeAsset('wood_floor');
    expect(ok).toBe(true);
    expect(useRoomStore.getState().floorBackgroundId).toBe('wood_floor');
    expect(useRoomStore.getState().roomLayout.some((r) => r.assetId === 'wood_floor')).toBe(false);
  });

  it('再次 placeAsset("wood_floor") 是冪等操作,不會建立重複 instance,floorBackgroundId 維持不變', () => {
    useRoomStore.setState((s) => ({ inventory: [...s.inventory, 'wood_floor'] }));
    useRoomStore.getState().placeAsset('wood_floor');
    const beforeLayoutLength = useRoomStore.getState().roomLayout.length;
    const ok = useRoomStore.getState().placeAsset('wood_floor');
    expect(ok).toBe(true);
    expect(useRoomStore.getState().floorBackgroundId).toBe('wood_floor');
    expect(useRoomStore.getState().roomLayout).toHaveLength(beforeLayoutLength);
  });

  it('removeByAssetId("wood_floor") 還原成預設的 base_floor', () => {
    useRoomStore.setState((s) => ({ inventory: [...s.inventory, 'wood_floor'] }));
    useRoomStore.getState().placeAsset('wood_floor');
    useRoomStore.getState().removeByAssetId('wood_floor');
    expect(useRoomStore.getState().floorBackgroundId).toBe('base_floor');
  });

  it('removeByAssetId("wood_floor") 在它不是目前地板背景時是無效操作(不動 floorBackgroundId)', () => {
    useRoomStore.getState().removeByAssetId('wood_floor');
    expect(useRoomStore.getState().floorBackgroundId).toBe('base_floor');
  });

  it('setFloorBackground 直接切換,不觸碰 inventory／purchases／roomLayout 其餘資料', () => {
    const before = useRoomStore.getState();
    useRoomStore.getState().setFloorBackground('wood_floor');
    const after = useRoomStore.getState();
    expect(after.floorBackgroundId).toBe('wood_floor');
    expect(after.inventory).toBe(before.inventory);
    expect(after.purchases).toBe(before.purchases);
    expect(after.roomLayout).toBe(before.roomLayout);
  });

  it('resetAll 把 floorBackgroundId 重設回 base_floor', () => {
    useRoomStore.getState().setFloorBackground('wood_floor');
    useRoomStore.getState().resetAll();
    expect(useRoomStore.getState().floorBackgroundId).toBe('base_floor');
  });
});

describe('房間配置保存(updateLayout)', () => {
  it('updateLayout 直接覆寫 roomLayout,重新讀取結果一致', () => {
    const layout = [{ instanceId: 'x_1', assetId: 'plant_small', x: 33, y: 44, scale: 1, flipX: true, layer: 0, placed: true }];
    useRoomStore.getState().updateLayout(layout);
    expect(useRoomStore.getState().roomLayout).toEqual(layout);
  });
});

describe('addPurchasedOnly 加入 inventory 去重', () => {
  it('已在 inventory 中的商品不會被重複加入', () => {
    useRoomStore.getState().addPurchasedOnly('plant_small', 90);
    useRoomStore.getState().addPurchasedOnly('plant_small', 90);
    const count = useRoomStore.getState().inventory.filter((id) => id === 'plant_small').length;
    expect(count).toBe(1);
  });
});

describe('正式美術素材接入後的舊資料相容(只換視覺來源,不動保存結構)', () => {
  it('換裝前就存在的房間配置(位置/翻轉/縮放/已擺放)透過 updateLayout 原樣保存與讀出', () => {
    // 模擬「換裝前」使用者已經把 plant_small(本批換成正式圖片的資產)擺在自訂位置且翻轉過
    const legacyLayout = [
      { instanceId: 'plant_small_legacy', assetId: 'plant_small', x: 12, y: 33, scale: 1.4, flipX: true, layer: 2, placed: true },
    ];
    useRoomStore.getState().updateLayout(legacyLayout);
    expect(useRoomStore.getState().roomLayout).toEqual(legacyLayout);
  });

  it('placeAsset 對有 defaultPosition 的資產(本批新素材)使用該座標,不使用區域錯開邏輯', () => {
    useRoomStore.setState((s) => ({ inventory: [...s.inventory, 'soft_rug'] }));
    useRoomStore.getState().placeAsset('soft_rug');
    const inst = useRoomStore.getState().roomLayout.find((r) => r.assetId === 'soft_rug');
    const def = findAsset('soft_rug');
    expect(inst).toBeDefined();
    expect(inst?.x).toBe(def?.defaultPosition?.x);
    expect(inst?.y).toBe(def?.defaultPosition?.y);
  });

  it('placeAsset 對沒有 defaultPosition 的既有資產,行為與換裝前完全一致(依區域錯開)', () => {
    useRoomStore.setState((s) => ({ inventory: [...s.inventory, 'cat_mug'] }));
    const ok = useRoomStore.getState().placeAsset('cat_mug');
    expect(ok).toBe(true);
    const inst = useRoomStore.getState().roomLayout.find((r) => r.assetId === 'cat_mug');
    // cat_mug 沒有 defaultPosition,y 應落在地板區域(> 50),而不是 defaultPosition 的固定座標
    expect(inst?.y).toBeGreaterThan(50);
  });
});

describe('使用者縮放／旋轉功能:新放入的物件 scale／rotationDeg 語意', () => {
  it('placeAsset 放入的新物件 scale=1、rotationDeg=0(=無額外使用者調整,顯示時由 defaultScale 自動套用資產校正比例)', () => {
    useRoomStore.setState((s) => ({ inventory: [...s.inventory, 'single_chair'] }));
    useRoomStore.getState().placeAsset('single_chair');
    const inst = useRoomStore.getState().roomLayout.find((r) => r.assetId === 'single_chair');
    expect(inst?.scale).toBe(1);
    expect(inst?.rotationDeg).toBe(0);
  });
});

describe('normalizeRoomLayout(storage migration:scale／rotationDeg 舊資料相容)', () => {
  it('舊資料沒有 rotationDeg 欄位時,遷移後補上 0', () => {
    const legacy = [{
      instanceId: 'a', assetId: 'single_chair', x: 12, y: 34, scale: 1.17, flipX: false, layer: 0, placed: true,
    }];
    const migrated = normalizeRoomLayout(legacy);
    expect(migrated[0].rotationDeg).toBe(0);
  });

  it('舊資料的 scale(放置當下烙印的資產校正比例快照)遷移後一律重設為 1,避免在新公式下被重複相乘', () => {
    const legacy = [{
      instanceId: 'a', assetId: 'single_chair', x: 12, y: 34, scale: 1.17, flipX: false, layer: 0, placed: true,
    }];
    const migrated = normalizeRoomLayout(legacy);
    expect(migrated[0].scale).toBe(1);
  });

  it('完全不動 x、y、flipX、assetId、instanceId、layer、placed', () => {
    const legacy = [{
      instanceId: 'keep_me', assetId: 'small_table', x: 41, y: 59, scale: 0.8, flipX: true, layer: 3, placed: true,
    }];
    const [migrated] = normalizeRoomLayout(legacy);
    expect(migrated.instanceId).toBe('keep_me');
    expect(migrated.assetId).toBe('small_table');
    expect(migrated.x).toBe(41);
    expect(migrated.y).toBe(59);
    expect(migrated.flipX).toBe(true);
    expect(migrated.layer).toBe(3);
    expect(migrated.placed).toBe(true);
  });

  it('非陣列或缺少 roomLayout 時安全退回空陣列,不拋出例外', () => {
    expect(normalizeRoomLayout(undefined)).toEqual([]);
    expect(normalizeRoomLayout(null)).toEqual([]);
    expect(normalizeRoomLayout('not-an-array')).toEqual([]);
  });
});

describe('ensureBackgroundAssets(第二批:舊房間缺少背景時自動補回 base_wall／base_floor)', () => {
  it('缺少 base_wall 時自動補回,其餘既有物件與其欄位完全不變', () => {
    const layout = [
      { instanceId: 'init_base_floor', assetId: 'base_floor', x: 50, y: 85, scale: 1, flipX: false, rotationDeg: 0, layer: 1, placed: true },
      { instanceId: 'x1', assetId: 'single_chair', x: 30, y: 72, scale: 1.1, flipX: true, rotationDeg: 5, layer: 2, placed: true },
    ];
    const result = ensureBackgroundAssets(layout);
    expect(result.some((r) => r.assetId === 'base_wall')).toBe(true);
    const chair = result.find((r) => r.instanceId === 'x1');
    expect(chair).toEqual(layout[1]);
  });

  it('base_wall／base_floor 都齊全時原樣不變(同一個陣列參考)', () => {
    const layout = [
      { instanceId: 'init_base_wall', assetId: 'base_wall', x: 15, y: 70, scale: 1, flipX: false, rotationDeg: 0, layer: 0, placed: true },
      { instanceId: 'init_base_floor', assetId: 'base_floor', x: 50, y: 85, scale: 1, flipX: false, rotationDeg: 0, layer: 1, placed: true },
    ];
    expect(ensureBackgroundAssets(layout)).toBe(layout);
  });

  it('兩者都缺少時各自補回一份,assetId 正確', () => {
    const result = ensureBackgroundAssets([]);
    expect(result.map((r) => r.assetId).sort()).toEqual(['base_floor', 'base_wall']);
  });
});

describe('migrateFloorBackground(v2→v3:wood_floor 舊 instance 搬進 floorBackgroundId 專用槽位)', () => {
  it('舊房間有 wood_floor 一般 instance 時,移出 roomLayout 並設為目前的 floorBackgroundId', () => {
    const layout = [
      { instanceId: 'init_base_floor', assetId: 'base_floor', x: 50, y: 85, scale: 1, flipX: false, rotationDeg: 0, layer: 1, placed: true },
      { instanceId: 'wood_floor_123', assetId: 'wood_floor', x: 50, y: 70, scale: 1, flipX: false, rotationDeg: 0, layer: 5, placed: true },
      { instanceId: 'x1', assetId: 'single_chair', x: 30, y: 72, scale: 1.1, flipX: true, rotationDeg: 5, layer: 2, placed: true },
    ];
    const result = migrateFloorBackground(layout, undefined);
    expect(result.floorBackgroundId).toBe('wood_floor');
    expect(result.roomLayout.some((r) => r.assetId === 'wood_floor')).toBe(false);
    // 其餘家具/背景完全不受影響,位置/欄位原樣保留
    expect(result.roomLayout.find((r) => r.instanceId === 'x1')).toEqual(layout[2]);
    expect(result.roomLayout.find((r) => r.instanceId === 'init_base_floor')).toEqual(layout[0]);
  });

  it('沒有舊 wood_floor instance 時,floorBackgroundId 退回預設 base_floor,roomLayout 不變', () => {
    const layout = [
      { instanceId: 'x1', assetId: 'single_chair', x: 30, y: 72, scale: 1.1, flipX: true, rotationDeg: 5, layer: 2, placed: true },
    ];
    const result = migrateFloorBackground(layout, undefined);
    expect(result.floorBackgroundId).toBe('base_floor');
    expect(result.roomLayout).toEqual(layout);
  });

  it('已經有 floorBackgroundId 時(理論上不會和舊 wood_floor instance 同時發生,但仍要正確),沿用既有值不覆蓋', () => {
    const layout = [{ instanceId: 'w1', assetId: 'wood_floor', x: 50, y: 70, scale: 1, flipX: false, rotationDeg: 0, layer: 5, placed: true }];
    const result = migrateFloorBackground(layout, 'base_floor');
    expect(result.floorBackgroundId).toBe('base_floor');
  });
});

describe('黑貓配件穿戴(equipCatAccessory／unequipCatAccessory):第一版只允許同時穿戴一件', () => {
  it('1. 未擁有 cat_scarf 時不可穿戴,回傳 false,catAccessoryId 維持 null', () => {
    const ok = useRoomStore.getState().equipCatAccessory('cat_scarf');
    expect(ok).toBe(false);
    expect(useRoomStore.getState().catAccessoryId).toBeNull();
  });

  it('2／3. 已擁有時可以穿戴,回傳 true,catAccessoryId 正確設為該 assetId', () => {
    useRoomStore.setState((s) => ({ inventory: [...s.inventory, 'cat_scarf'] }));
    const ok = useRoomStore.getState().equipCatAccessory('cat_scarf');
    expect(ok).toBe(true);
    expect(useRoomStore.getState().catAccessoryId).toBe('cat_scarf');
  });

  it('4. 取消穿戴後回到 null', () => {
    useRoomStore.setState((s) => ({ inventory: [...s.inventory, 'cat_scarf'] }));
    useRoomStore.getState().equipCatAccessory('cat_scarf');
    useRoomStore.getState().unequipCatAccessory();
    expect(useRoomStore.getState().catAccessoryId).toBeNull();
  });

  it('取消穿戴在沒有穿戴中的配件時是安全的無效操作', () => {
    useRoomStore.getState().unequipCatAccessory();
    expect(useRoomStore.getState().catAccessoryId).toBeNull();
  });

  it('不可穿戴非 catAccessory 類別的資產,即使已擁有(例如一般家具)', () => {
    useRoomStore.setState((s) => ({ inventory: [...s.inventory, 'plant_small'] }));
    const ok = useRoomStore.getState().equipCatAccessory('plant_small');
    expect(ok).toBe(false);
    expect(useRoomStore.getState().catAccessoryId).toBeNull();
  });

  it('不可穿戴不存在的 assetId,不拋出例外', () => {
    expect(() => useRoomStore.getState().equipCatAccessory('does_not_exist')).not.toThrow();
    expect(useRoomStore.getState().equipCatAccessory('does_not_exist')).toBe(false);
    expect(useRoomStore.getState().catAccessoryId).toBeNull();
  });

  it('equipCatAccessory／unequipCatAccessory 不會建立第二套 inventory,也不影響 purchases', () => {
    useRoomStore.getState().addPurchasedOnly('cat_scarf', 160);
    const before = useRoomStore.getState();
    useRoomStore.getState().equipCatAccessory('cat_scarf');
    const after = useRoomStore.getState();
    expect(after.inventory).toBe(before.inventory);
    expect(after.purchases).toBe(before.purchases);
  });

  it('resetAll 把 catAccessoryId 重設回 null', () => {
    useRoomStore.setState((s) => ({ inventory: [...s.inventory, 'cat_scarf'] }));
    useRoomStore.getState().equipCatAccessory('cat_scarf');
    useRoomStore.getState().resetAll();
    expect(useRoomStore.getState().catAccessoryId).toBeNull();
  });
});

describe('sanitizeEquippedAccessory(資料安全:無效/未擁有的 catAccessoryId 自動回退 null)', () => {
  it('id 為 null 時直接回傳 null', () => {
    expect(sanitizeEquippedAccessory(null, ['cat_scarf'])).toBeNull();
  });

  it('inventory 未包含該 id(未擁有)時回退 null', () => {
    expect(sanitizeEquippedAccessory('cat_scarf', [])).toBeNull();
  });

  it('assetId 不存在於 ASSET_DEFINITIONS 時回退 null,不拋出例外', () => {
    expect(() => sanitizeEquippedAccessory('does_not_exist', ['does_not_exist'])).not.toThrow();
    expect(sanitizeEquippedAccessory('does_not_exist', ['does_not_exist'])).toBeNull();
  });

  it('assetId 存在但不是 catAccessory 類別時回退 null(例如指向一般家具)', () => {
    expect(sanitizeEquippedAccessory('plant_small', ['plant_small'])).toBeNull();
  });

  it('已擁有且是合法 catAccessory 資產時原樣保留', () => {
    expect(sanitizeEquippedAccessory('cat_scarf', ['cat_scarf'])).toBe('cat_scarf');
  });

  it('10. 舊資料 migrate(version<4)時,合法的 catAccessoryId 原樣保留(模擬重開 App 讀取本機儲存資料)', () => {
    const persisted: { catAccessoryId: string | undefined; inventory: string[] } = { catAccessoryId: 'cat_scarf', inventory: ['cat_scarf'] };
    const migrated = { ...persisted, catAccessoryId: sanitizeEquippedAccessory(persisted.catAccessoryId, persisted.inventory) };
    expect(migrated.catAccessoryId).toBe('cat_scarf');
  });

  it('10. 舊資料完全沒有 catAccessoryId 欄位時(undefined),安全 migration 為 null', () => {
    const persisted: { catAccessoryId: string | undefined; inventory: string[] } = { catAccessoryId: undefined, inventory: [] };
    expect(sanitizeEquippedAccessory(persisted.catAccessoryId, persisted.inventory)).toBeNull();
  });
});

describe('第二批正式素材:舊房間配置相容(重新整理後 roomLayout 內容一致)', () => {
  it('updateLayout 保存後,即使包含新舊混合資產(第一批+第二批),重新讀取結果完全一致', () => {
    const layout = [
      { instanceId: 'a', assetId: 'wood_table', x: 20, y: 60, scale: 1, flipX: false, rotationDeg: 0, layer: 0, placed: true },
      { instanceId: 'b', assetId: 'single_chair', x: 40, y: 70, scale: 1.2, flipX: true, rotationDeg: -10, layer: 1, placed: true },
    ];
    useRoomStore.getState().updateLayout(layout);
    expect(useRoomStore.getState().roomLayout).toEqual(layout);
  });

  it('placeAsset 對第二批新資產一樣採用 scale=1／rotationDeg=0 語意,且用 defaultPosition(不用區域錯開)', () => {
    useRoomStore.setState((s) => ({ inventory: [...s.inventory, 'round_rug'] }));
    useRoomStore.getState().placeAsset('round_rug');
    const inst = useRoomStore.getState().roomLayout.find((r) => r.assetId === 'round_rug');
    const def = findAsset('round_rug');
    expect(inst?.scale).toBe(1);
    expect(inst?.rotationDeg).toBe(0);
    expect(inst?.x).toBe(def?.defaultPosition?.x);
    expect(inst?.y).toBe(def?.defaultPosition?.y);
  });
});
