import type { RoomAssetInstance } from '../types';
import type { ScaleConfig, RotationConfig } from '../data/roomAssets';

/**
 * 房間物件縮放／旋轉的集中計算與 transform 組合。所有元件一律透過這裡的函式讀取/調整
 * scale、rotationDeg,不在各元件內各自拼接 transform 字串,避免 translate/rotate/scale/flip
 * 順序不一致或某處漏套用 sanitize 造成 NaN／位置跳動。
 */

function clampNumber(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

function roundTo2(value: number): number {
  return Math.round(value * 100) / 100;
}

/** 非有限數值、負數或 0 一律視為未設定,退回 1(對應「舊物件沒有 scale 時視為 1」與「不允許 NaN/Infinity/負數」) */
export function sanitizeScale(value: unknown): number {
  const n = typeof value === 'number' ? value : Number(value);
  if (!Number.isFinite(n) || n <= 0) return 1;
  return n;
}

/** 非有限數值一律視為未設定,退回 0(對應「舊物件沒有 rotationDeg 時視為 0」) */
export function sanitizeRotation(value: unknown): number {
  const n = typeof value === 'number' ? value : Number(value);
  if (!Number.isFinite(n)) return 0;
  return n;
}

/** finalScale = 資產原始校正比例(defaultScale)× 使用者房間內調整值(instance.scale),不覆寫 defaultScale 本身 */
export function computeFinalScale(defaultScale: number, instanceScale: unknown): number {
  const safeDefault = Number.isFinite(defaultScale) && defaultScale > 0 ? defaultScale : 1;
  return safeDefault * sanitizeScale(instanceScale);
}

/**
 * 集中組合房間物件的 CSS transform,順序固定為:
 * translate(置中) → rotate(使用者旋轉) → scale(defaultScale × 使用者縮放) → scaleX(翻轉)。
 * 縮放與旋轉皆以物件中心為基準(transform-origin: center center),翻轉不改變中心,
 * 三者互不干擾——即使同時翻轉+旋轉+縮放,中心位置也不會跳動。
 */
export function buildItemTransformStyle(
  item: Pick<RoomAssetInstance, 'scale' | 'rotationDeg' | 'flipX'>,
  defaultScale: number,
): { transform: string; transformOrigin: string } {
  const finalScale = computeFinalScale(defaultScale, item.scale);
  const rotation = sanitizeRotation(item.rotationDeg);
  const flip = item.flipX ? -1 : 1;
  return {
    transform: `translate(-50%, -50%) rotate(${rotation}deg) scale(${finalScale}) scaleX(${flip})`,
    transformOrigin: 'center center',
  };
}

// ── 使用者縮放操作(純函式,供 store/頁面呼叫,亦方便單元測試)──

export function canIncreaseScale(item: RoomAssetInstance, cfg: ScaleConfig): boolean {
  if (!cfg.allowScale) return false;
  return roundTo2(sanitizeScale(item.scale) + cfg.scaleStep) <= cfg.maxUserScale + 1e-6;
}

export function canDecreaseScale(item: RoomAssetInstance, cfg: ScaleConfig): boolean {
  if (!cfg.allowScale) return false;
  return roundTo2(sanitizeScale(item.scale) - cfg.scaleStep) >= cfg.minUserScale - 1e-6;
}

/** delta 為正表示放大、負表示縮小;結果會被限制在 [minUserScale, maxUserScale] 內並四捨五入到小數點後兩位 */
export function applyScaleDelta(item: RoomAssetInstance, cfg: ScaleConfig, delta: number): RoomAssetInstance {
  if (!cfg.allowScale) return item;
  const next = roundTo2(clampNumber(sanitizeScale(item.scale) + delta, cfg.minUserScale, cfg.maxUserScale));
  return { ...item, scale: next };
}

export function resetInstanceScale(item: RoomAssetInstance): RoomAssetInstance {
  return { ...item, scale: 1 };
}

// ── 使用者旋轉操作 ──

export function canRotateLeft(item: RoomAssetInstance, cfg: RotationConfig): boolean {
  if (!cfg.allowRotate) return false;
  return sanitizeRotation(item.rotationDeg) - cfg.rotationStep >= cfg.minRotationDeg - 1e-6;
}

export function canRotateRight(item: RoomAssetInstance, cfg: RotationConfig): boolean {
  if (!cfg.allowRotate) return false;
  return sanitizeRotation(item.rotationDeg) + cfg.rotationStep <= cfg.maxRotationDeg + 1e-6;
}

/** delta 為正表示向右旋轉、負表示向左旋轉;結果限制在 [minRotationDeg, maxRotationDeg] 內,不做 0~360 正規化 */
export function applyRotationDelta(item: RoomAssetInstance, cfg: RotationConfig, delta: number): RoomAssetInstance {
  if (!cfg.allowRotate) return item;
  const next = clampNumber(sanitizeRotation(item.rotationDeg) + delta, cfg.minRotationDeg, cfg.maxRotationDeg);
  return { ...item, rotationDeg: next };
}

export function resetInstanceRotation(item: RoomAssetInstance): RoomAssetInstance {
  return { ...item, rotationDeg: 0 };
}

/**
 * 畫布邊界保護:x／y 一律限制在 [0,100](百分比座標)。以本專案目前的縮放上限(各資產
 * maxUserScale × defaultScale 最大約 2.5 倍)計算,物件半徑相對畫布寬度最大也僅約 30%,
 * 因此只要中心點維持在 [0,100] 內,物件本體必定至少有 50% 落在可視範圍內,遠高於「至少
 * 保留 25%」的規格要求。這裡刻意不做像素級外接框碰撞計算(依規格「不要做複雜碰撞」),
 * 只做這一層簡單、保守的邊界校正,且完全不影響使用者設定的 scale／rotationDeg。
 */
export function correctPositionForBounds(item: RoomAssetInstance): RoomAssetInstance {
  const x = clampNumber(item.x, 0, 100);
  const y = clampNumber(item.y, 0, 100);
  if (x === item.x && y === item.y) return item;
  return { ...item, x, y };
}
