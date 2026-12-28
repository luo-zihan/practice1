import { describe, expect, it } from 'vitest';

/**
 * 專案沒有安裝 @testing-library/react,無法在 vitest 內真的渲染房間頁面觀察互動,
 * 這裡比照 routes/record/editNavigation.test.ts 的作法改用原始碼掃描,鎖定「cat_scarf
 * (黑貓配件)不被當成一般家具自由擺放」跨檔案的關鍵呼叫,作為自動化回歸防呆;
 * 實際畫面行為仍需人工在裝置/瀏覽器上驗收。
 */
const thisComponents = import.meta.glob('./*.tsx', { query: '?raw', import: 'default', eager: true }) as Record<string, string>;
const roomRoutes = import.meta.glob('../routes/room/*.tsx', { query: '?raw', import: 'default', eager: true }) as Record<string, string>;
const mainRoutes = import.meta.glob('../routes/main/*.tsx', { query: '?raw', import: 'default', eager: true }) as Record<string, string>;

function sourceOf(files: Record<string, string>, filename: string): string {
  const entry = Object.entries(files).find(([path]) => path.endsWith(filename));
  expect(entry, `找不到來源檔案:${filename}`).toBeDefined();
  return entry![1];
}

describe('cat_scarf(黑貓配件)不會在房間相關畫面被當成一般家具自由擺放', () => {
  it('RoomCanvas 的 pointItems 用 isFreelyPlaceableCategory 過濾,不是單純排除 wallFloor', () => {
    const src = sourceOf(thisComponents, 'room.tsx');
    expect(src).toContain('isFreelyPlaceableCategory(findAsset(i.assetId)?.roomCategory)');
  });

  it('RoomEditPage 的「選擇要放入房間的資產」清單排除 catAccessory', () => {
    const src = sourceOf(roomRoutes, 'RoomEditPage.tsx');
    expect(src).toContain("def?.roomCategory !== 'catAccessory'");
  });

  it('ShopPage 購買後不對 catAccessory 顯示「立即擺放」,改導向資產庫穿戴', () => {
    const src = sourceOf(roomRoutes, 'ShopPage.tsx');
    expect(src).toContain("item.roomCategory === 'catAccessory'");
    expect(src).toContain('catAccessory.goToInventory');
    expect(src).not.toMatch(/roomCategory === 'catAccessory'[\s\S]{0,80}placeNow/);
  });

  it('InventoryPage 對 catAccessory 顯示「已擁有」,不提供放置/收回按鈕', () => {
    const src = sourceOf(roomRoutes, 'InventoryPage.tsx');
    expect(src).toContain("def.roomCategory === 'catAccessory'");
  });
});

describe('wood_floor(地板背景)是專用槽位,不是一般 draggable roomLayout instance,也不會被畫成房間中央一塊矩形木板平台', () => {
  it('RoomCanvas 不再從 roomLayout 篩選地板背景陣列,改用 floorBackgroundId 專用槽位的 FloorBackground', () => {
    const src = sourceOf(thisComponents, 'room.tsx');
    expect(src).not.toContain('floorBands');
    expect(src).toContain('<FloorBackground assetId={floorBackgroundId ?? \'base_floor\'} />');
  });

  it('FloorBackground 永遠是純展示用的 <div>,不接 onClick/selected,不會出現選取框或移動/縮放/旋轉控制', () => {
    const src = sourceOf(thisComponents, 'room.tsx');
    const match = src.match(/function FloorBackground[\s\S]*?\n}\n/);
    expect(match, '找不到 FloorBackground 函式').not.toBeNull();
    const fnSrc = match![0];
    expect(fnSrc).not.toContain('onClick');
    expect(fnSrc).not.toContain('<button');
    expect(fnSrc).not.toContain('selected');
  });

  it('RoomEditPage／RoomPage 把 floorBackgroundId 傳給 RoomCanvas', () => {
    const editSrc = sourceOf(roomRoutes, 'RoomEditPage.tsx');
    expect(editSrc).toContain('floorBackgroundId={floorBackgroundId}');
    const roomPageSrc = sourceOf(mainRoutes, 'RoomPage.tsx');
    expect(roomPageSrc).toContain('floorBackgroundId={floorBackgroundId}');
  });

  it('RoomEditPage 的一般家具擺放清單也排除地板背景資產(isFloorBackgroundCandidate),避免 wood_floor 透過 addFromInventory 變成一般 instance', () => {
    const src = sourceOf(roomRoutes, 'RoomEditPage.tsx');
    expect(src).toContain('!isFloorBackgroundCandidate(def)');
  });

  it('InventoryPage 用 floorBackgroundId(不是 roomLayout)判斷地板背景資產是否已套用', () => {
    const src = sourceOf(roomRoutes, 'InventoryPage.tsx');
    expect(src).toContain('isFloorBackgroundCandidate(def) ? floorBackgroundId === def.id : placedIds.has(def.id)');
  });
});

describe('黑貓配件 overlay(cat_scarf 疊圖):11. 房間黑貓／12. 小黑頁預覽都要顯示', () => {
  it('CatImage.tsx 匯出 CatWithAccessory,黑貓本體(CatImage)完全沒被改動', () => {
    const src = sourceOf(thisComponents, 'CatImage.tsx');
    expect(src).toContain('export function CatWithAccessory');
    expect(src).toContain('export function CatImage');
    // overlay 元件內部呼叫既有的 CatImage 顯示黑貓本體,不是複製一份黑貓渲染邏輯
    const overlayMatch = src.match(/export function CatWithAccessory[\s\S]*/);
    expect(overlayMatch![0]).toContain('<CatImage mood={mood}');
  });

  it('RoomCanvas(房間黑貓)用 CatWithAccessory 顯示 equippedCatAccessoryId,不是純 CatImage', () => {
    const src = sourceOf(thisComponents, 'room.tsx');
    expect(src).toContain('CatWithAccessory mood="idle" accessoryId={equippedCatAccessoryId ?? null} placement="roomIdle"');
    expect(src).not.toContain('<CatImage');
  });

  it('RoomPage／RoomEditPage 把 catAccessoryId 傳給 RoomCanvas 的 equippedCatAccessoryId', () => {
    const roomPageSrc = sourceOf(mainRoutes, 'RoomPage.tsx');
    expect(roomPageSrc).toContain('equippedCatAccessoryId={catAccessoryId}');
    const editSrc = sourceOf(roomRoutes, 'RoomEditPage.tsx');
    expect(editSrc).toContain('equippedCatAccessoryId={catAccessoryId}');
  });

  it('CatPage(小黑頁)透過 CatCompanionCard 傳入 accessoryId／accessoryPlacement="catPage" 顯示 overlay', () => {
    const src = sourceOf(roomRoutes, 'CatPage.tsx');
    expect(src).toContain('accessoryId={catAccessoryId}');
    expect(src).toContain('accessoryPlacement="catPage"');
  });

  it('CatCompanionCard 只在有傳 accessoryPlacement 時才切換成 CatWithAccessory,其餘既有呼叫端(首頁陪伴卡等)完全不受影響', () => {
    const src = sourceOf(thisComponents, 'cards.tsx');
    expect(src).toContain('accessoryPlacement ? (');
    expect(src).toContain('<CatWithAccessory mood={mood} accessoryId={accessoryId ?? null} placement={accessoryPlacement}');
    expect(src).toContain('<CatImage mood={mood} className="cat-card__avatar-img" />');
  });

  it('配件 overlay 不是 room instance:兩層都沒有素材時直接退回純 CatImage,不會顯示破圖或空白方框', () => {
    const src = sourceOf(thisComponents, 'CatImage.tsx');
    expect(src).toContain('if (!def || (!art?.back && !art?.front))');
  });

  it('overlay 容器用 .cat-with-accessory__slot 這個專用 class,不接受互動(見 components.css 的 pointer-events: none)', () => {
    const src = sourceOf(thisComponents, 'CatImage.tsx');
    expect(src).toContain('className="cat-with-accessory__slot cat-with-accessory__slot--back"');
    expect(src).toContain('className="cat-with-accessory__slot cat-with-accessory__slot--front"');
  });
});

describe('cat_scarf 前後分層穿戴(back/front):不再是「整張圍巾浮在黑貓最上層」', () => {
  it('1／2. CatWithAccessory 的 return JSX 裡,DOM 順序是 back → CatImage → front(對應正式渲染順序)', () => {
    const src = sourceOf(thisComponents, 'CatImage.tsx');
    // 只看「兩層都存在」時實際會 return 的那段 JSX(<span className="cat-with-accessory">...</span>),
    // 排除前面 fallback 分支(!def || 兩層都缺席時)也會出現的另一個 <CatImage mood={mood} 呼叫
    const returnMatch = src.match(/<span className="cat-with-accessory">[\s\S]*?<\/span>\s*\);\s*\n}/);
    expect(returnMatch, '找不到 CatWithAccessory 的 return JSX').not.toBeNull();
    const jsx = returnMatch![0];
    const backIndex = jsx.indexOf('cat-with-accessory__slot--back');
    const catImageIndex = jsx.indexOf('<CatImage mood={mood}');
    const frontIndex = jsx.indexOf('cat-with-accessory__slot--front');
    expect(backIndex).toBeGreaterThan(-1);
    expect(catImageIndex).toBeGreaterThan(-1);
    expect(frontIndex).toBeGreaterThan(-1);
    expect(backIndex).toBeLessThan(catImageIndex);
    expect(catImageIndex).toBeLessThan(frontIndex);
  });

  it('CatImage.tsx 的說明有記錄「back 層需要負數 z-index + 外層 isolation」這個關鍵技巧(避免以後有人誤刪,見 components.css 的實際規則)', () => {
    const src = sourceOf(thisComponents, 'CatImage.tsx');
    expect(src).toContain('isolation: isolate');
    expect(src).toMatch(/z-index[:：]-1/);
  });

  it('back／front 各自獨立判斷是否存在,缺少其中一層時安全 fallback(不會因為另一層缺席就整個不渲染)', () => {
    const src = sourceOf(thisComponents, 'CatImage.tsx');
    expect(src).toContain('{art.back && (');
    expect(src).toContain('{art.front && (');
  });

  it('CatWithAccessory 不會寫死 cat_scarf 的單張圖片路徑當 fallback(資料只來自 CAT_ACCESSORY_OVERLAY_ART 查表,是否有 art 完全由資料決定;目前 cat_scarf 沒有素材,見 catAssets.test.ts)', () => {
    const catImageSrc = sourceOf(thisComponents, 'CatImage.tsx');
    expect(catImageSrc).not.toContain('cat_scarf.PNG');
    expect(catImageSrc).not.toContain('cat-scarf');
  });

  it('CatPage／InventoryPage 在配件已穿戴但尚無 overlay 素材時,顯示誠實的「素材製作中」提示,不繼續顯示舊版完整圍巾', () => {
    const catPageSrc = sourceOf(roomRoutes, 'CatPage.tsx');
    expect(catPageSrc).toContain('hasCatAccessoryOverlayArt');
    expect(catPageSrc).toContain('catAccessory.overlayPending');
    const inventorySrc = sourceOf(roomRoutes, 'InventoryPage.tsx');
    expect(inventorySrc).toContain('hasCatAccessoryOverlayArt');
    expect(inventorySrc).toContain('catAccessory.overlayPending');
  });

  it('首頁(HomePage)陪伴卡透過共用的 CatCompanionCard 傳入 accessoryId／accessoryPlacement="homeCard" 顯示目前穿戴的配件,不是另外寫一套 back/cat/front DOM(沒有直接引用 CatWithAccessory)', () => {
    const homeSrc = sourceOf(mainRoutes, 'HomePage.tsx');
    expect(homeSrc).not.toContain('CatWithAccessory');
    expect(homeSrc).toContain('accessoryId={catAccessoryId}');
    expect(homeSrc).toContain('accessoryPlacement="homeCard"');
  });

  it('首頁(HomePage)用 useRoomStore((s) => s.catAccessoryId) 讀取目前穿戴配件,跟 RoomPage/CatPage 是同一顆 selector、同一份穿戴狀態,不建立新狀態、不複製 inventory 邏輯', () => {
    const homeSrc = sourceOf(mainRoutes, 'HomePage.tsx');
    expect(homeSrc).toContain("import { useRoomStore } from '../../stores/roomStore'");
    expect(homeSrc).toContain('useRoomStore((s) => s.catAccessoryId)');
    expect(homeSrc).not.toContain('inventory');
  });
});
