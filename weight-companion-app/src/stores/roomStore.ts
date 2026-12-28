import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import type { Purchase, RoomAssetInstance } from '../types';
import {
  INITIAL_ROOM_ASSET_IDS, findAsset, isFloorBackgroundCandidate, type AssetZone,
} from '../data/roomAssets';
import { ACHIEVEMENT_DEFS } from '../data/achievements';

export const DEFAULT_FLOOR_BACKGROUND_ID = 'base_floor';

/**
 * 依牆面／地板區域給新放入物件一個合理的初始位置,而不是永遠疊在畫布正中央(50,50)。
 * existingCount 用來把同一區域內連續新增的物件稍微錯開,避免完全重疊。
 */
export function defaultPositionForZone(zone: AssetZone, existingCount: number): { x: number; y: number } {
  const spread = existingCount % 5;
  const x = 20 + spread * 15;
  const y = zone === 'wall' ? 20 : 72;
  return { x: Math.min(80, x), y };
}

function defaultLayout(): RoomAssetInstance[] {
  const positions = [
    { x: 15, y: 70 }, { x: 50, y: 85 }, { x: 30, y: 55 }, { x: 70, y: 60 }, { x: 80, y: 30 },
  ];
  return INITIAL_ROOM_ASSET_IDS.map((id, i) => ({
    instanceId: `init_${id}`, assetId: id, x: positions[i].x, y: positions[i].y, scale: 1, flipX: false, rotationDeg: 0, layer: i, placed: true,
  }));
}

/** 舊資料相容:確保每個房間物件都有合法的 scale／rotationDeg,不動 x、y、flipX、assetId、instanceId */
export function normalizeRoomLayout(layout: unknown): RoomAssetInstance[] {
  if (!Array.isArray(layout)) return [];
  return layout.map((raw) => {
    const item = raw as RoomAssetInstance;
    return { ...item, scale: 1, rotationDeg: 0 };
  });
}

/**
 * 舊資料相容:base_wall／base_floor 在本批之前是一般 WallFloorBand,理論上可能已被使用者透過
 * 當時的「收回」操作移除過。鎖定背景功能上線後不再有 UI 路徑可以移除它們,但舊房間若缺少,
 * 這裡自動補回預設背景,不影響其餘既有物件的位置／翻轉／縮放／角度。
 */
export function ensureBackgroundAssets(layout: RoomAssetInstance[]): RoomAssetInstance[] {
  const missing: RoomAssetInstance[] = [];
  if (!layout.some((r) => r.assetId === 'base_wall')) {
    missing.push({
      instanceId: 'init_base_wall', assetId: 'base_wall', x: 15, y: 70, scale: 1, flipX: false, rotationDeg: 0, layer: -2, placed: true,
    });
  }
  if (!layout.some((r) => r.assetId === 'base_floor')) {
    missing.push({
      instanceId: 'init_base_floor', assetId: 'base_floor', x: 50, y: 85, scale: 1, flipX: false, rotationDeg: 0, layer: -1, placed: true,
    });
  }
  return missing.length > 0 ? [...missing, ...layout] : layout;
}

/**
 * 舊資料相容:wood_floor 上一批換裝時仍是塞進 roomLayout 的一般 instance(會被畫成房間中央一塊
 * 矩形木板平台,而不是真正鋪滿整個地板背景)。這裡把舊的 wood_floor instance 從 roomLayout 移除,
 * 改寫入新的 floorBackgroundId 專用槽位;若沒有舊 instance 則維持預設 base_floor。不影響其餘
 * 家具/裝飾的位置,也不觸碰 inventory／purchases(不重複扣款、不清除購買紀錄)。
 */
export function migrateFloorBackground(
  layout: RoomAssetInstance[],
  currentFloorBackgroundId: string | undefined
): { roomLayout: RoomAssetInstance[]; floorBackgroundId: string } {
  const legacyInstance = layout.find((r) => r.assetId === 'wood_floor');
  return {
    roomLayout: legacyInstance ? layout.filter((r) => r.assetId !== 'wood_floor') : layout,
    floorBackgroundId: currentFloorBackgroundId ?? (legacyInstance ? 'wood_floor' : DEFAULT_FLOOR_BACKGROUND_ID),
  };
}

/**
 * 資料安全防呆:目前穿戴中的黑貓配件(catAccessoryId)如果指向使用者沒擁有、或根本不存在／
 * 不是 catAccessory 類別的資產 id(例如舊備份匯入後與目前 inventory 對不上、或未來移除了某個
 * 配件定義),一律安全回退為 null,不拋出例外、也不會顯示破圖——黑貓 overlay 那層(CatWithAccessory)
 * 本身也有 findAsset 找不到就不顯示 overlay 的防呆,這裡是在「資料」這一層先做一次乾淨的校正。
 */
export function sanitizeEquippedAccessory(id: string | null | undefined, inventory: string[]): string | null {
  if (!id) return null;
  if (!inventory.includes(id)) return null;
  const def = findAsset(id);
  if (!def || def.roomCategory !== 'catAccessory') return null;
  return id;
}

interface RoomState {
  inventory: string[]; // owned assetIds (includes initial + purchased)
  purchases: Purchase[];
  roomLayout: RoomAssetInstance[];
  /**
   * 目前選中的地板背景資產 id(如 'base_floor' 或 'wood_floor')。這是獨立於 roomLayout 的專用槽位,
   * 地板背景資產(isFloorBackgroundCandidate)一律透過這裡套用/切換,不會出現在 roomLayout 陣列裡,
   * 因此不受一般家具的 x/y/scale/rotation/layer/stackPriority 排序邏輯影響,也不能被選取或搬動。
   */
  floorBackgroundId: string;
  /**
   * 目前穿戴中的黑貓配件 assetId(如 'cat_scarf'),null = 沒有穿戴任何配件。第一版只允許同時
   * 穿戴一件主要配件(不是陣列)。透過 equipCatAccessory／unequipCatAccessory 這兩個 action 變更,
   * 不會、也不應該直接用 set({ catAccessoryId: ... }) 繞過擁有狀態檢查。
   */
  catAccessoryId: string | null;
  achievementsUnlocked: Record<string, string>; // id -> unlockedAt
  hasArrangedRoomOnce: boolean;

  addPurchasedOnly: (itemId: string, price: number) => void;
  updateLayout: (layout: RoomAssetInstance[]) => void;
  placeAsset: (assetId: string) => boolean;
  removeInstance: (instanceId: string) => void;
  removeByAssetId: (assetId: string) => void;
  setFloorBackground: (assetId: string) => void;
  /** 穿戴黑貓配件;僅擁有中(inventory)的 catAccessory 類別資產可以成功穿戴,否則回傳 false 且不變更狀態 */
  equipCatAccessory: (assetId: string) => boolean;
  /** 取消穿戴,回到 null;沒有穿戴中的配件時是安全的無效操作 */
  unequipCatAccessory: () => void;
  unlockAchievement: (id: string) => void;
  markRoomArranged: () => void;
  resetAll: () => void;
}

export const useRoomStore = create<RoomState>()(
  persist(
    (set, get) => ({
      inventory: [...INITIAL_ROOM_ASSET_IDS],
      purchases: [],
      roomLayout: defaultLayout(),
      floorBackgroundId: DEFAULT_FLOOR_BACKGROUND_ID,
      catAccessoryId: null,
      achievementsUnlocked: {},
      hasArrangedRoomOnce: false,

      addPurchasedOnly: (itemId, price) => {
        const s = get();
        if (s.inventory.includes(itemId)) return;
        set({
          inventory: [...s.inventory, itemId],
          purchases: [...s.purchases, { itemId, purchasedAt: new Date().toISOString(), price }],
        });
        if (s.purchases.length === 0) get().unlockAchievement('first_purchase');
      },
      updateLayout: (layout) => set({ roomLayout: layout }),
      placeAsset: (assetId) => {
        const s = get();
        const def = findAsset(assetId);
        // 黑貓配件(如 cat_scarf)尚未有房間內展示位置,不可當成一般家具塞進 roomLayout 自由擺放
        // (未來透過 catAccessoryId 接上黑貓 overlay,見 data/roomAssets.ts 的 isFreelyPlaceableCategory)
        if (def?.roomCategory === 'catAccessory') return false;
        // 地板背景資產(如 wood_floor)一律走專用槽位切換,不建立一般 roomLayout instance;
        // 重複套用同一個地板背景是冪等操作,一樣回傳 true(不是錯誤)
        if (isFloorBackgroundCandidate(def)) {
          get().setFloorBackground(assetId);
          return true;
        }
        const alreadyPlaced = s.roomLayout.some((r) => r.assetId === assetId);
        // uniquePerRoom(目前所有資產預設都是)且已經放置過時直接擋下,不產生第二個副本
        if (alreadyPlaced && (def?.uniquePerRoom ?? true)) return false;
        const zone = def?.defaultZone ?? 'floor';
        // 有指定 defaultPosition 的資產(目前為正式美術素材批次)優先使用該座標;
        // 沒有指定時沿用既有依區域錯開的邏輯,舊資產完全不受影響
        const { x, y } = def?.defaultPosition ?? defaultPositionForZone(zone, s.roomLayout.length);
        const instanceId = `${assetId}_${Date.now()}`;
        // scale 是「使用者在房間內的調整值」,不是資產原始校正比例——新放入的物件預設沒有額外調整(=1),
        // 顯示時由 finalScale = def.defaultScale × instance.scale 自動套用資產本身的校正比例,見 roomTransform.ts
        set({
          roomLayout: [...s.roomLayout, {
            instanceId, assetId, x, y, scale: 1, flipX: false, rotationDeg: 0, layer: s.roomLayout.length, placed: true,
          }],
        });
        return true;
      },
      removeInstance: (instanceId) => set((s) => ({ roomLayout: s.roomLayout.filter((r) => r.instanceId !== instanceId) })),
      removeByAssetId: (assetId) => set((s) => {
        const def = findAsset(assetId);
        // 地板背景資產「收回」= 還原成預設地板背景,不去 roomLayout 陣列裡找(它從來就不在裡面)
        if (isFloorBackgroundCandidate(def)) {
          if (s.floorBackgroundId !== assetId) return s;
          return { floorBackgroundId: DEFAULT_FLOOR_BACKGROUND_ID };
        }
        const inst = s.roomLayout.find((r) => r.assetId === assetId);
        if (!inst) return s;
        return { roomLayout: s.roomLayout.filter((r) => r.instanceId !== inst.instanceId) };
      }),
      setFloorBackground: (assetId) => set({ floorBackgroundId: assetId }),
      equipCatAccessory: (assetId) => {
        const s = get();
        const def = findAsset(assetId);
        if (!def || def.roomCategory !== 'catAccessory') return false;
        if (!s.inventory.includes(assetId)) return false;
        set({ catAccessoryId: assetId });
        return true;
      },
      unequipCatAccessory: () => set({ catAccessoryId: null }),
      unlockAchievement: (id) => set((s) => (s.achievementsUnlocked[id] ? s : { achievementsUnlocked: { ...s.achievementsUnlocked, [id]: new Date().toISOString() } })),
      markRoomArranged: () => {
        const s = get();
        if (!s.hasArrangedRoomOnce) {
          set({ hasArrangedRoomOnce: true });
          get().unlockAchievement('first_room_arrange');
        }
      },
      resetAll: () => set({
        inventory: [...INITIAL_ROOM_ASSET_IDS],
        purchases: [],
        roomLayout: defaultLayout(),
        floorBackgroundId: DEFAULT_FLOOR_BACKGROUND_ID,
        catAccessoryId: null,
        achievementsUnlocked: {},
        hasArrangedRoomOnce: false,
      }),
    }),
    {
      name: 'wca:v1:room',
      version: 4,
      // v0→v1:新增使用者縮放／旋轉功能。舊資料的 scale 欄位存的是「放置當下的資產校正比例」快照,
      // 在新的 finalScale = def.defaultScale × instance.scale 公式下若直接沿用會被重複相乘、越變越大,
      // 因此一律重設為 1(=沒有額外使用者調整,顯示上等同套用當下最新的資產校正比例);rotationDeg 補上 0。
      // v1→v2:第二批正式素材將 base_wall／base_floor 鎖定為不可收回的背景。舊房間若曾經(在此限制
      // 上線前)被收回過而缺少其中之一,這裡自動補回,避免出現「牆面/地板破洞」。
      // v2→v3:wood_floor 改走專用的 floorBackgroundId 槽位(修正被畫成房間中央一塊矩形木板平台、
      // 沒有真正取代地板背景的問題)。舊房間若已有 wood_floor 的一般 instance,搬進 floorBackgroundId
      // 並從 roomLayout 移除;沒有的話維持預設 base_floor。
      // v3→v4:黑貓配件穿戴功能上線。catAccessoryId 欄位本身早就存在(舊資料沒有這個欄位時,
      // zustand persist 預設合併邏輯本來就會安全退回初始值 null,不需要另外處理),這裡只補一次
      // 校正:若舊資料的 catAccessoryId 指向使用者沒擁有、或不是 catAccessory 類別的資產,回退為 null。
      // 四次 migration 皆完全不動其餘 x、y、flipX、assetId、instanceId,也不觸碰 inventory／purchases／已購買狀態。
      migrate: (persistedState, version) => {
        let state = persistedState as RoomState;
        if (version < 1) {
          state = { ...state, roomLayout: normalizeRoomLayout(state?.roomLayout) };
        }
        if (version < 2) {
          state = { ...state, roomLayout: ensureBackgroundAssets(state?.roomLayout ?? []) };
        }
        if (version < 3) {
          const { roomLayout, floorBackgroundId } = migrateFloorBackground(state?.roomLayout ?? [], state?.floorBackgroundId);
          state = { ...state, roomLayout, floorBackgroundId };
        }
        if (version < 4) {
          state = { ...state, catAccessoryId: sanitizeEquippedAccessory(state?.catAccessoryId, state?.inventory ?? []) };
        }
        return state;
      },
    }
  )
);

export const ALL_ACHIEVEMENTS = ACHIEVEMENT_DEFS;
