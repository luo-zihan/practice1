export type CatMood = 'idle' | 'wave' | 'cheer' | 'thinking';

/** 集中式黑貓素材映射,對應 public/cats/ 內實際檔名 */
export const CAT_ASSETS: Record<CatMood, string> = {
  idle: '/cats/cat-idle.png',
  wave: '/cats/cat-wave.png',
  cheer: '/cats/cat-cheer.png',
  thinking: '/cats/cat-thinking.png',
};

export type CatAccessoryPlacementKey = 'roomIdle' | 'catPage' | 'homeCard';
/** back = 繞到頸部後方/兩側,疊在黑貓本體「後面」;front = 正面圍巾與垂下部分,疊在黑貓本體「前面」 */
export type CatAccessoryLayerKey = 'back' | 'front';

export interface CatAccessoryLayerAnchor { top: string; left: string; width: string }

/**
 * 黑貓配件 overlay 疊圖位置——集中設定,不在 CatImage.tsx／room.tsx／CatPage.tsx 內散落 magic number。
 * 改為前後兩層(back／front)各自一組錨點,對應真正的「穿戴」畫法:back 層先畫、被黑貓本體壓在
 * 下面(繞頸後方/兩側的部分),front 層後畫、疊在黑貓本體上面(正面與垂下部分)——見 CatImage.tsx
 * 的 CatWithAccessory,渲染順序固定是 back → CatImage → front,並用 CSS `isolation: isolate`
 * + back 層 `z-index: -1` 確保 back 真的畫在黑貓「後面」(不能只靠 DOM 順序,detail 見該檔案註解)。
 *
 * 每一層仍是「錨點」:overlay 容器的中心點座標(top/left,相對於黑貓圖片本身框內的百分比)與寬度
 * (相對於黑貓圖片寬度的百分比),容器用 transform: translate(-50%, -50%) 讓 top/left 代表中心點,
 * 高度由該層素材自己的 crop.aspectRatio 依寬度等比例算出,不會變形。
 *
 * 目前 room(RoomCanvas 的 idle 黑貓)、catPage(小黑頁預覽)與 homeCard(首頁陪伴卡)都是用
 * CatImage 原生比例(1:1,contain,無裁切)顯示同一張 cat-idle.png,「頸部」在圖片上的相對位置
 * 一致,只是最終顯示尺寸(px)不同(room 依 clamp(90px,28vw,150px) 響應式縮放、catPage 固定
 * 76px、homeCard 固定 112px 的 hero 卡尺寸),仍分開列出三個 key,方便未來任一情境改變裁切方式
 * 或改用不同姿勢時可以獨立調整。
 *
 * roomIdle／catPage 這組數值是依實機影片驗收回饋反覆調過的錨點,共兩輪:第一輪把 top 往上移到
 * 貼近頸部(黑貓身體最窄處,同寬度下更容易讓 back 兩側露出、front 形成橫向包住脖子的視覺)、width
 * 放寬解決「一小塊布貼在胸前」的問題;第二輪驗收回饋改成 front 偏大偏厚、back 露出略多、整體像
 * 大圈圍脖套在身上,因此把 front／back 的 width 都略微縮小(front 縮得比 back 多,收窄胸前與
 * 兩側的量),front 的 top 再往下微調(讓嘴巴/下巴更自然露出、不整片被圍巾吃掉),back 的 top
 * 維持不動。left 兩輪都維持置中不動。
 *
 * homeCard 是新增的第三個情境(首頁陪伴卡,固定 112px 正方形頭像框,比 roomIdle/catPage 都更緊湊),
 * 第一版數值取 catPage 那組再把 width 各收窄約 2 個百分點當安全邊界(避免在較小的固定尺寸卡片裡
 * 貼齊邊框),尚未經過實機驗收微調,標記為第一版估計值。
 *
 * 這三組數值都還要靠 CAT_ACCESSORY_OVERLAY_ART 的 crop 把素材裁到緊貼實際內容後才會準確對齊
 * (見下方說明)。
 */
export const CAT_ACCESSORY_PLACEMENT: Record<CatAccessoryPlacementKey, Record<CatAccessoryLayerKey, CatAccessoryLayerAnchor>> = {
  roomIdle: {
    back: { top: '53%', left: '52%', width: '36%' },
    front: { top: '57%', left: '52%', width: '29%' },
  },
  catPage: {
    back: { top: '54%', left: '52%', width: '40%' },
    front: { top: '58%', left: '52%', width: '33%' },
  },
  homeCard: {
    back: { top: '54%', left: '52%', width: '38%' },
    front: { top: '58%', left: '52%', width: '31%' },
  },
};

export interface CatAccessoryLayerCrop { width: string; height: string; left: string; top: string; aspectRatio: string }
export interface CatAccessoryLayerArt { imagePath: string; crop?: CatAccessoryLayerCrop }

/**
 * 黑貓配件「穿戴用」前後分層素材——依 assetId 個別列出 back／front 兩張透明 PNG 的路徑(與可選的
 * 裁切留白設定)。這是實際會疊到黑貓身上的圖層,跟 AssetDefinition.imagePath(商店/資產庫縮圖用的
 * 單張完整圖片)是兩回事,互不影響:縮圖繼續用原本那張 cat_scarf.PNG,不受這裡影響。
 *
 * cat_scarf 目前登記 back／front 兩層,分別對應 public/room-assets/cat-scarf-back.png 與
 * cat-scarf-front.png(皆非 AssetDefinition.imagePath 用的那張 cat_scarf.PNG 縮圖)。兩張素材的
 * 實際畫布都是 1536×1024,但畫好的內容只占畫布中央一小塊(四周留白很多):back 的彎曲布料只占
 * 畫布約 60% 寬 × 27% 高,front 的頸圈/流蘇只占約 46% 寬 × 48% 高。第一版 crop 用 100%/100%
 * 直接顯示整張畫布,等於連同大片透明留白一起等比縮小塞進錨點框,實機驗收看起來就是「一小塊布貼
 * 在胸前」——這不是錨點 top/left/width 的問題,是 crop 沒有把留白裁掉。因此這次把 crop 改成
 * 「裁到緊貼實際內容」的做法:width/height 用 (100 / 內容占比) 放大 <img> 本身,left/top 用
 * 負值把內容的左上角推到容器左上角,讓容器(被 overflow:hidden 裁切)只顯示畫好的部分、撐滿整個
 * 錨點框,aspectRatio 也改成內容區塊本身的寬高比(不是整張畫布的 3:2)。數值依實測透明像素邊界
 * (含些許安全邊界,避免切到邊緣抗鋸齒)換算,不是憑感覺猜的。
 */
export const CAT_ACCESSORY_OVERLAY_ART: Record<string, Partial<Record<CatAccessoryLayerKey, CatAccessoryLayerArt>>> = {
  cat_scarf: {
    back: {
      imagePath: '/room-assets/cat-scarf-back.png',
      crop: { width: '161%', height: '345%', left: '-31%', top: '-90%', aspectRatio: '3.21' },
    },
    front: {
      imagePath: '/room-assets/cat-scarf-front.png',
      crop: { width: '217%', height: '208%', left: '-59%', top: '-71%', aspectRatio: '1.44' },
    },
  },
};

/** 該配件是否已經有至少一層可用的正式穿戴 overlay 素材(back 或 front 任一張存在即算) */
export function hasCatAccessoryOverlayArt(assetId: string | null | undefined): boolean {
  if (!assetId) return false;
  const art = CAT_ACCESSORY_OVERLAY_ART[assetId];
  return !!(art?.back || art?.front);
}
