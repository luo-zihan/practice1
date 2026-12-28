import { useNavigate } from 'react-router-dom';
import { AppScaffold, TopAppBar } from '../../components/layout';
import { AssetCard } from '../../components/cards';
import { EmptyState } from '../../components/feedback';
import { PrimaryButton } from '../../components/buttons';
import { useI18n } from '../../i18n';
import { useRoomStore } from '../../stores/roomStore';
import { findAsset } from '../../data/roomAssets';

export default function MemoriesPage() {
  const navigate = useNavigate();
  const { t } = useI18n();
  const purchases = useRoomStore((s) => s.purchases);

  // 階段完成獎勵資產以 price 0 免費發放,以此和一般商店購買區分為「旅程紀念」
  const mementos = purchases.filter((p) => p.price === 0);

  return (
    <AppScaffold>
      <TopAppBar title={t('room.memories')} onBack={() => navigate('/room')} />
      <div className="stack">
        {mementos.length === 0 ? (
          <EmptyState
            icon="🎁"
            title={t('room.memories.empty')}
            action={<PrimaryButton style={{ width: 'auto' }} onClick={() => navigate('/room')}>{t('room.memories.backToRoom')}</PrimaryButton>}
          />
        ) : (
          <div className="row wrap">
            {mementos.map((m) => {
              const def = findAsset(m.itemId);
              return <AssetCard key={m.itemId + m.purchasedAt} assetId={m.itemId} name={def ? t(def.nameKey) : m.itemId} />;
            })}
          </div>
        )}
      </div>
    </AppScaffold>
  );
}
