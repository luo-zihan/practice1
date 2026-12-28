import { useState, type CSSProperties } from 'react';
import { useI18n } from '../i18n';
import {
  CAT_ASSETS, CAT_ACCESSORY_PLACEMENT, CAT_ACCESSORY_OVERLAY_ART,
  type CatMood, type CatAccessoryPlacementKey, type CatAccessoryLayerAnchor, type CatAccessoryLayerArt,
} from '../data/catAssets';
import { findAsset } from '../data/roomAssets';

/** 黑貓素材共用元件:等比例顯示、不拉伸;載入失敗時顯示中性占位 */
export function CatImage({ mood, className, style, alt }: { mood: CatMood; className?: string; style?: CSSProperties; alt?: string }) {
  const { t } = useI18n();
  const [broken, setBroken] = useState(false);
  const altText = alt ?? t(`cat.alt.${mood}`);

  if (broken) {
    return (
      <span className={`cat-image cat-image--fallback ${className ?? ''}`} style={style} role="img" aria-label={t('error.imageLoadFailed')}>
        <span aria-hidden="true">🖼</span>
      </span>
    );
  }
  return (
    <img
      className={`cat-image ${className ?? ''}`}
      style={style}
      src={CAT_ASSETS[mood]}
      alt={altText}
      onError={() => setBroken(true)}
    />
  );
}

function layerSlotStyle(anchor: CatAccessoryLayerAnchor, art: CatAccessoryLayerArt): CSSProperties {
  return {
    top: anchor.top, left: anchor.left, width: anchor.width, aspectRatio: art.crop?.aspectRatio ?? '1',
  };
}

function layerImgStyle(art: CatAccessoryLayerArt): CSSProperties | undefined {
  if (!art.crop) return undefined;
  return {
    width: art.crop.width, height: art.crop.height, left: art.crop.left, top: art.crop.top,
  };
}

/**
 * 黑貓 + 配件 overlay 共用元件:黑貓本體(CatImage)完全不動,配件是真正的「前後分層穿戴」——
 * back 層先畫(繞頸後方/兩側),接著畫黑貓本體,最後畫 front 層(正面與垂下部分),DOM 順序就是
 * back → CatImage → front。但 CSS 預設的畫面堆疊規則裡,absolute 定位元素一律畫在「未定位、
 * block 層級」的內容(黑貓 <img> 因為全站 `img{display:block}` 屬於這類)之上,不管 DOM 順序前後,
 * 所以光靠 DOM 順序沒辦法讓 back 層真的被黑貓壓在下面。因此外層 `.cat-with-accessory` 用
 * `isolation: isolate` 開一個獨立的疊放層級(stacking context),裡面的 back 層再用
 * `z-index:-1`(見 components.css 的 `.cat-with-accessory__slot--back`),兩者搭配才能讓
 * back 真的畫在黑貓「後面」、front 畫在黑貓「前面」,而且只影響黑貓自己這一小塊範圍,不會
 * 意外蓋到房間裡其他家具或地板背景的疊放順序。
 *
 * 只要 back／front 任一層有素材(CAT_ACCESSORY_OVERLAY_ART)就會渲染該層;兩層都沒有素材時
 * (目前 cat_scarf 就是這個狀態,見 catAssets.ts 的說明)直接退回純 CatImage,不會顯示破圖、
 * 空白方框,也不會再顯示舊版那張「整張圍巾浮在黑貓最上層」的畫面。純展示用,沒有 onClick/選取
 * 狀態,不接受拖曳/旋轉/縮放/翻轉——配件不是 room instance,也不是可編輯的房間資產。
 */
export function CatWithAccessory({
  mood, accessoryId, placement, className, style,
}: {
  mood: CatMood;
  accessoryId: string | null;
  placement: CatAccessoryPlacementKey;
  className?: string;
  style?: CSSProperties;
}) {
  const { t } = useI18n();
  const def = accessoryId ? findAsset(accessoryId) : undefined;
  const art = def ? CAT_ACCESSORY_OVERLAY_ART[def.id] : undefined;

  if (!def || (!art?.back && !art?.front)) {
    return <CatImage mood={mood} className={className} style={style} />;
  }

  const anchors = CAT_ACCESSORY_PLACEMENT[placement];
  const accessoryName = t(def.nameKey);

  return (
    <span className="cat-with-accessory">
      {art.back && (
        <span className="cat-with-accessory__slot cat-with-accessory__slot--back" style={layerSlotStyle(anchors.back, art.back)}>
          {/* 後層被黑貓本體壓在下面,對畫面來說是裝飾性的,不重複朗讀配件名稱(由 front 層承載) */}
          <img className="cat-with-accessory__img" style={layerImgStyle(art.back)} src={art.back.imagePath} alt="" aria-hidden="true" />
        </span>
      )}
      <CatImage mood={mood} className={className} style={style} />
      {art.front && (
        <span className="cat-with-accessory__slot cat-with-accessory__slot--front" style={layerSlotStyle(anchors.front, art.front)}>
          <img className="cat-with-accessory__img" style={layerImgStyle(art.front)} src={art.front.imagePath} alt={accessoryName} />
        </span>
      )}
    </span>
  );
}
