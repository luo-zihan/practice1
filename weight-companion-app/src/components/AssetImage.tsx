import { useState, type CSSProperties } from 'react';
import { useI18n } from '../i18n';
import { findAsset } from '../data/roomAssets';

/**
 * 房間資產共用視覺元件:illustrated 資產顯示正式圖片(等比例、不拉伸、無背景色塊),
 * placeholder 資產維持顯示 emoji,圖片載入失敗時退回中性占位——與 CatImage 相同的 fallback 慣例。
 *
 * usePreviewScale:商店卡／資產庫縮圖屬於獨立情境,套用 AssetDefinition.previewScale(若有設定)
 * 只是讓縮圖裁切殘留的留白視覺上更一致,與房間內代表真實相對大小的 defaultScale 完全無關、互不影響。
 */
export function AssetImage({
  assetId, className, style, usePreviewScale = false,
}: { assetId: string; className?: string; style?: CSSProperties; usePreviewScale?: boolean }) {
  const { t } = useI18n();
  const [broken, setBroken] = useState(false);
  const def = findAsset(assetId);
  const name = def ? t(def.nameKey) : assetId;
  const previewTransform = usePreviewScale && def?.previewScale && def.previewScale !== 1
    ? { transform: `scale(${def.previewScale})` }
    : undefined;
  const mergedStyle = previewTransform ? { ...style, ...previewTransform } : style;

  if (broken) {
    return (
      <span className={`asset-image asset-image--fallback ${className ?? ''}`} style={style} role="img" aria-label={t('error.imageLoadFailed')}>
        <span aria-hidden="true">🖼</span>
      </span>
    );
  }

  if (def?.visualType === 'illustrated' && def.imagePath) {
    return (
      <img
        className={`asset-image ${className ?? ''}`}
        style={mergedStyle}
        src={def.imagePath}
        alt={name}
        onError={() => setBroken(true)}
      />
    );
  }

  return (
    <span className={`asset-image asset-image--emoji ${className ?? ''}`} style={style} aria-hidden="true">
      {def?.emoji ?? '🎁'}
    </span>
  );
}
