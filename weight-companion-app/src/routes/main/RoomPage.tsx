import { useNavigate } from 'react-router-dom';
import { AppScaffold, TopAppBar } from '../../components/layout';
import { RoomCanvas } from '../../components/room';
import { CatCompanionCard } from '../../components/cards';
import { SecondaryButton } from '../../components/buttons';
import { useI18n } from '../../i18n';
import { useRoomStore } from '../../stores/roomStore';
import { useRewardStore } from '../../stores/rewardStore';

const LINKS = [
  { to: '/room/edit', key: 'room.arrange' },
  { to: '/room/inventory', key: 'room.inventory' },
  { to: '/room/shop', key: 'room.shop' },
  { to: '/room/cat', key: 'room.cat' },
  { to: '/room/achievements', key: 'room.achievements' },
  { to: '/room/memories', key: 'room.memories' },
];

export default function RoomPage() {
  const navigate = useNavigate();
  const { t } = useI18n();
  const roomLayout = useRoomStore((s) => s.roomLayout);
  const floorBackgroundId = useRoomStore((s) => s.floorBackgroundId);
  const catAccessoryId = useRoomStore((s) => s.catAccessoryId);
  const walletBalance = useRewardStore((s) => s.wallet.balance);

  return (
    <AppScaffold>
      <TopAppBar
        title={t('room.title')}
        right={<span className="text-sm" style={{ color: 'var(--color-token)' }}>✨ {walletBalance}</span>}
      />
      <div className="stack">
        <RoomCanvas
          layout={roomLayout}
          floorBackgroundId={floorBackgroundId}
          equippedCatAccessoryId={catAccessoryId}
          editable={false}
          onCatTap={() => navigate('/room/cat')}
        />
        <CatCompanionCard message={t('room.cat.tap1')} onTap={() => navigate('/room/cat')} accessoryId={catAccessoryId} accessoryPlacement="catPage" />
        <div className="row wrap">
          {LINKS.map((link) => (
            <SecondaryButton key={link.to} style={{ width: 'auto' }} onClick={() => navigate(link.to)}>
              {t(link.key)}
            </SecondaryButton>
          ))}
        </div>
      </div>
    </AppScaffold>
  );
}
