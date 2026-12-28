import { describe, expect, it } from 'vitest';
import {
  sanitizeScale, sanitizeRotation, computeFinalScale, buildItemTransformStyle,
  applyScaleDelta, applyRotationDelta, resetInstanceScale, resetInstanceRotation,
  canIncreaseScale, canDecreaseScale, canRotateLeft, canRotateRight,
  correctPositionForBounds,
} from './roomTransform';
import type { RoomAssetInstance } from '../types';
import type { ScaleConfig, RotationConfig } from '../data/roomAssets';

const CHAIR_SCALE: ScaleConfig = {
  allowScale: true, minUserScale: 0.8, maxUserScale: 1.3, scaleStep: 0.05,
};
const CHAIR_ROTATION: RotationConfig = {
  allowRotate: true, minRotationDeg: -15, maxRotationDeg: 15, rotationStep: 5,
};
const RUG_ROTATION: RotationConfig = {
  allowRotate: false, minRotationDeg: 0, maxRotationDeg: 0, rotationStep: 5,
};
const WALL_LAMP_ROTATION: RotationConfig = {
  allowRotate: true, minRotationDeg: -10, maxRotationDeg: 10, rotationStep: 5,
};

function makeItem(overrides: Partial<RoomAssetInstance> = {}): RoomAssetInstance {
  return {
    instanceId: 'x_1', assetId: 'single_chair', x: 50, y: 50, scale: 1, flipX: false, rotationDeg: 0, layer: 0, placed: true, ...overrides,
  };
}

describe('sanitizeScale / sanitizeRotation(非法資料安全 fallback)', () => {
  it('NaN、Infinity、負數、0、undefined 一律退回 1(scale)', () => {
    expect(sanitizeScale(NaN)).toBe(1);
    expect(sanitizeScale(Infinity)).toBe(1);
    expect(sanitizeScale(-Infinity)).toBe(1);
    expect(sanitizeScale(-0.5)).toBe(1);
    expect(sanitizeScale(0)).toBe(1);
    expect(sanitizeScale(undefined)).toBe(1);
    expect(sanitizeScale('not-a-number')).toBe(1);
  });

  it('合法正數原樣保留', () => {
    expect(sanitizeScale(1.1)).toBe(1.1);
  });

  it('NaN、Infinity、undefined 一律退回 0(rotationDeg)', () => {
    expect(sanitizeRotation(NaN)).toBe(0);
    expect(sanitizeRotation(Infinity)).toBe(0);
    expect(sanitizeRotation(undefined)).toBe(0);
    expect(sanitizeRotation('bad')).toBe(0);
  });

  it('合法角度(含負值)原樣保留,不做 0~360 正規化', () => {
    expect(sanitizeRotation(-15)).toBe(-15);
    expect(sanitizeRotation(15)).toBe(15);
  });
});

describe('computeFinalScale(finalScale = defaultScale × instance.scale,不覆寫 defaultScale)', () => {
  it('正常情況下相乘', () => {
    expect(computeFinalScale(1.46, 1.1)).toBeCloseTo(1.606, 5);
  });
  it('instance.scale 非法時視為 1,defaultScale 本身不受影響', () => {
    expect(computeFinalScale(1.46, NaN)).toBeCloseTo(1.46, 5);
  });
});

describe('buildItemTransformStyle(集中組合 transform,順序固定 translate→rotate→scale→flip)', () => {
  it('包含 translate、rotate、scale、scaleX,且 transform-origin 為 center center', () => {
    const style = buildItemTransformStyle({ scale: 1.1, rotationDeg: 5, flipX: true }, 1.46);
    expect(style.transform).toMatch(/^translate\(-50%, -50%\) rotate\(5deg\) scale\(1\.606\d*\) scaleX\(-1\)$/);
    expect(style.transformOrigin).toBe('center center');
  });

  it('未翻轉時 scaleX 為 1,角度為 0 時 rotate(0deg)', () => {
    const style = buildItemTransformStyle({ scale: 1, rotationDeg: 0, flipX: false }, 1);
    expect(style.transform).toContain('rotate(0deg)');
    expect(style.transform).toContain('scaleX(1)');
  });

  it('rotationDeg 為 undefined(舊資料)時視為 0,不會產生 NaN', () => {
    const style = buildItemTransformStyle({ scale: 1, rotationDeg: undefined, flipX: false }, 1);
    expect(style.transform).not.toContain('NaN');
    expect(style.transform).toContain('rotate(0deg)');
  });
});

describe('applyScaleDelta / clamp(木椅 0.8~1.3,step 0.05)', () => {
  it('連續放大到上限後不再超過,按鈕條件(canIncreaseScale)同步回報已達上限', () => {
    let item = makeItem({ scale: 1 });
    for (let i = 0; i < 10; i++) item = applyScaleDelta(item, CHAIR_SCALE, CHAIR_SCALE.scaleStep);
    expect(item.scale).toBe(1.3);
    expect(canIncreaseScale(item, CHAIR_SCALE)).toBe(false);
  });

  it('連續縮小到下限後不再低於,按鈕條件同步回報已達下限', () => {
    let item = makeItem({ scale: 1 });
    for (let i = 0; i < 10; i++) item = applyScaleDelta(item, CHAIR_SCALE, -CHAIR_SCALE.scaleStep);
    expect(item.scale).toBe(0.8);
    expect(canDecreaseScale(item, CHAIR_SCALE)).toBe(false);
  });

  it('快速連點(短時間內連續呼叫)不會超出上下限,每次都以當下最新值為基準', () => {
    let item = makeItem({ scale: 1.28 });
    item = applyScaleDelta(item, CHAIR_SCALE, CHAIR_SCALE.scaleStep); // -> 1.3(封頂)
    item = applyScaleDelta(item, CHAIR_SCALE, CHAIR_SCALE.scaleStep); // 再點一次,仍應封頂在 1.3
    expect(item.scale).toBe(1.3);
  });

  it('浮點值保存前四捨五入到小數點後兩位', () => {
    const item = applyScaleDelta(makeItem({ scale: 0.949999999 }), CHAIR_SCALE, 0.05);
    expect(item.scale).toBe(1);
  });

  it('不支援縮放的資產(allowScale=false)呼叫後原樣不變', () => {
    const cfg: ScaleConfig = { ...CHAIR_SCALE, allowScale: false };
    const item = applyScaleDelta(makeItem({ scale: 1 }), cfg, 0.05);
    expect(item.scale).toBe(1);
    expect(canIncreaseScale(item, cfg)).toBe(false);
    expect(canDecreaseScale(item, cfg)).toBe(false);
  });
});

describe('applyRotationDelta / clamp', () => {
  it('木椅可旋轉到 +15° 後不能再向右,-15° 後不能再向左', () => {
    let item = makeItem({ rotationDeg: 0 });
    for (let i = 0; i < 10; i++) item = applyRotationDelta(item, CHAIR_ROTATION, CHAIR_ROTATION.rotationStep);
    expect(item.rotationDeg).toBe(15);
    expect(canRotateRight(item, CHAIR_ROTATION)).toBe(false);

    item = makeItem({ rotationDeg: 0 });
    for (let i = 0; i < 10; i++) item = applyRotationDelta(item, CHAIR_ROTATION, -CHAIR_ROTATION.rotationStep);
    expect(item.rotationDeg).toBe(-15);
    expect(canRotateLeft(item, CHAIR_ROTATION)).toBe(false);
  });

  it('壁燈只能在 -10°~+10° 之間', () => {
    let item = makeItem({ assetId: 'wall_lamp', rotationDeg: 0 });
    for (let i = 0; i < 10; i++) item = applyRotationDelta(item, WALL_LAMP_ROTATION, WALL_LAMP_ROTATION.rotationStep);
    expect(item.rotationDeg).toBe(10);
    item = makeItem({ assetId: 'wall_lamp', rotationDeg: 0 });
    for (let i = 0; i < 10; i++) item = applyRotationDelta(item, WALL_LAMP_ROTATION, -WALL_LAMP_ROTATION.rotationStep);
    expect(item.rotationDeg).toBe(-10);
  });

  it('地毯(allowRotate=false)呼叫後角度不變,canRotateLeft/Right 一律 false', () => {
    const item = applyRotationDelta(makeItem({ assetId: 'soft_rug', rotationDeg: 0 }), RUG_ROTATION, 5);
    expect(item.rotationDeg).toBe(0);
    expect(canRotateLeft(item, RUG_ROTATION)).toBe(false);
    expect(canRotateRight(item, RUG_ROTATION)).toBe(false);
  });

  it('翻轉後再旋轉、旋轉後再縮放,都不影響 x/y(中心位置不跳動)', () => {
    const base = makeItem({ x: 33, y: 66, flipX: false, scale: 1, rotationDeg: 0 });
    const flipped = { ...base, flipX: true };
    const rotated = applyRotationDelta(flipped, CHAIR_ROTATION, 5);
    const scaled = applyScaleDelta(rotated, CHAIR_SCALE, 0.05);
    expect(scaled.x).toBe(33);
    expect(scaled.y).toBe(66);
    expect(scaled.flipX).toBe(true);
    expect(scaled.rotationDeg).toBe(5);
    expect(scaled.scale).toBe(1.05);
  });
});

describe('resetInstanceScale / resetInstanceRotation', () => {
  it('重設大小只影響 scale,不影響其他欄位', () => {
    const item = makeItem({
      scale: 1.3, x: 10, y: 20, flipX: true, rotationDeg: 8,
    });
    const reset = resetInstanceScale(item);
    expect(reset.scale).toBe(1);
    expect(reset.x).toBe(10);
    expect(reset.y).toBe(20);
    expect(reset.flipX).toBe(true);
    expect(reset.rotationDeg).toBe(8);
  });

  it('重設角度只影響 rotationDeg,不影響其他欄位', () => {
    const item = makeItem({
      scale: 1.2, x: 10, y: 20, flipX: true, rotationDeg: -15,
    });
    const reset = resetInstanceRotation(item);
    expect(reset.rotationDeg).toBe(0);
    expect(reset.scale).toBe(1.2);
    expect(reset.x).toBe(10);
    expect(reset.y).toBe(20);
  });

  it('所有調整函式皆為純函式,不修改傳入的原始物件(不保存離開時可安全復原)', () => {
    const original = makeItem({ scale: 1, rotationDeg: 0 });
    const frozen = Object.freeze({ ...original });
    expect(() => applyScaleDelta(frozen as RoomAssetInstance, CHAIR_SCALE, 0.05)).not.toThrow();
    expect(() => applyRotationDelta(frozen as RoomAssetInstance, CHAIR_ROTATION, 5)).not.toThrow();
    expect(() => resetInstanceScale(frozen as RoomAssetInstance)).not.toThrow();
    expect(frozen.scale).toBe(1);
    expect(frozen.rotationDeg).toBe(0);
  });
});

describe('correctPositionForBounds(畫布邊界保護,不動 scale／rotationDeg)', () => {
  it('x/y 已在 [0,100] 內時原樣不變', () => {
    const item = makeItem({ x: 50, y: 60, scale: 1.3, rotationDeg: 10 });
    const corrected = correctPositionForBounds(item);
    expect(corrected).toEqual(item);
  });

  it('x/y 超出 [0,100] 時被拉回邊界,scale／rotationDeg 不變', () => {
    const item = makeItem({
      x: -20, y: 150, scale: 1.2, rotationDeg: -5,
    });
    const corrected = correctPositionForBounds(item);
    expect(corrected.x).toBe(0);
    expect(corrected.y).toBe(100);
    expect(corrected.scale).toBe(1.2);
    expect(corrected.rotationDeg).toBe(-5);
  });
});
