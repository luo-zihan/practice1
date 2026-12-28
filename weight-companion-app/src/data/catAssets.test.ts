import { describe, expect, it } from 'vitest';
import {
  CAT_ASSETS, CAT_ACCESSORY_PLACEMENT, CAT_ACCESSORY_OVERLAY_ART, hasCatAccessoryOverlayArt,
  type CatMood, type CatAccessoryLayerAnchor,
} from './catAssets';

describe('CAT_ASSETS', () => {
  it('四種黑貓姿勢都有對應的 /cats/ 圖片路徑', () => {
    const moods: CatMood[] = ['idle', 'wave', 'cheer', 'thinking'];
    for (const mood of moods) {
      expect(CAT_ASSETS[mood]).toMatch(/^\/cats\/.+\.png$/i);
    }
  });
});

function expectPercentAnchor(anchor: CatAccessoryLayerAnchor) {
  expect(anchor.top).toMatch(/%$/);
  expect(anchor.left).toMatch(/%$/);
  expect(anchor.width).toMatch(/%$/);
  // 明確排除固定像素單位,避免不同螢幕寬度(320/360/390/412px)下錨點位置跑掉
  expect(anchor.top).not.toMatch(/px$/);
  expect(anchor.left).not.toMatch(/px$/);
  expect(anchor.width).not.toMatch(/px$/);
}

describe('CAT_ACCESSORY_PLACEMENT(前後分層 overlay 錨點:back/front 各自一組,15. 不同寬度下定位穩定)', () => {
  it('roomIdle／catPage／homeCard 三個情境都有 back／front 兩層設定,且全部是百分比字串而不是固定像素', () => {
    for (const placementKey of ['roomIdle', 'catPage', 'homeCard'] as const) {
      const config = CAT_ACCESSORY_PLACEMENT[placementKey];
      expect(config, `缺少 ${placementKey} 的設定`).toBeDefined();
      for (const layerKey of ['back', 'front'] as const) {
        expect(config[layerKey], `缺少 ${placementKey}.${layerKey} 的錨點設定`).toBeDefined();
        expectPercentAnchor(config[layerKey]);
      }
    }
  });

  it('每一層錨點的百分比數值都落在合理範圍內(0-100),不會把配件定位到黑貓框外', () => {
    for (const placementKey of ['roomIdle', 'catPage', 'homeCard'] as const) {
      for (const layerKey of ['back', 'front'] as const) {
        const anchor = CAT_ACCESSORY_PLACEMENT[placementKey][layerKey];
        expect(parseFloat(anchor.top)).toBeGreaterThan(0);
        expect(parseFloat(anchor.top)).toBeLessThan(100);
        expect(parseFloat(anchor.left)).toBeGreaterThan(0);
        expect(parseFloat(anchor.left)).toBeLessThan(100);
        expect(parseFloat(anchor.width)).toBeGreaterThan(0);
        expect(parseFloat(anchor.width)).toBeLessThanOrEqual(100);
      }
    }
  });

  it('每一層錨點垂直位置都落在頸部／胸前範圍(y > 45%),不會蓋住上半部的臉／眼睛', () => {
    for (const placementKey of ['roomIdle', 'catPage', 'homeCard'] as const) {
      for (const layerKey of ['back', 'front'] as const) {
        expect(parseFloat(CAT_ACCESSORY_PLACEMENT[placementKey][layerKey].top)).toBeGreaterThan(45);
      }
    }
  });

  it('roomIdle／catPage／homeCard 各自獨立設定,不是同一個物件參考,調整其中一個不會牽動另一個', () => {
    expect(CAT_ACCESSORY_PLACEMENT.roomIdle).not.toBe(CAT_ACCESSORY_PLACEMENT.catPage);
    expect(CAT_ACCESSORY_PLACEMENT.homeCard).not.toBe(CAT_ACCESSORY_PLACEMENT.catPage);
    expect(CAT_ACCESSORY_PLACEMENT.homeCard).not.toBe(CAT_ACCESSORY_PLACEMENT.roomIdle);
  });
});

describe('CAT_ACCESSORY_OVERLAY_ART(前後分層穿戴素材)', () => {
  it('cat_scarf 已登記 back／front 兩層,路徑指向 public/room-assets 內的正式穿戴素材(不是 cat_scarf.PNG 縮圖)', () => {
    expect(CAT_ACCESSORY_OVERLAY_ART.cat_scarf?.back?.imagePath).toBe('/room-assets/cat-scarf-back.png');
    expect(CAT_ACCESSORY_OVERLAY_ART.cat_scarf?.front?.imagePath).toBe('/room-assets/cat-scarf-front.png');
  });

  it('cat_scarf 兩層都有 crop.aspectRatio,避免疊圖套用預設正方形比例造成非正方形素材被擠壓變形', () => {
    expect(CAT_ACCESSORY_OVERLAY_ART.cat_scarf?.back?.crop?.aspectRatio).toBeTruthy();
    expect(CAT_ACCESSORY_OVERLAY_ART.cat_scarf?.front?.crop?.aspectRatio).toBeTruthy();
  });

  it('hasCatAccessoryOverlayArt:cat_scarf 已有正式前後分層素材,回傳 true', () => {
    expect(hasCatAccessoryOverlayArt('cat_scarf')).toBe(true);
  });

  it('hasCatAccessoryOverlayArt 對 null／undefined／不存在的 id 都安全回傳 false,不拋出例外', () => {
    expect(hasCatAccessoryOverlayArt(null)).toBe(false);
    expect(hasCatAccessoryOverlayArt(undefined)).toBe(false);
    expect(hasCatAccessoryOverlayArt('does_not_exist')).toBe(false);
  });
});
