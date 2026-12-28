import { useNavigate } from 'react-router-dom';
import { AppScaffold, TopAppBar } from '../../components/layout';
import { useI18n } from '../../i18n';
import { useRoomStore, ALL_ACHIEVEMENTS } from '../../stores/roomStore';

export default function AchievementsPage() {
  const navigate = useNavigate();
  const { t } = useI18n();
  const achievementsUnlocked = useRoomStore((s) => s.achievementsUnlocked);

  return (
    <AppScaffold>
      <TopAppBar title={t('room.achievements')} onBack={() => navigate('/room')} />
      <div className="stack">
        {ALL_ACHIEVEMENTS.map((a) => {
          const unlockedAt = achievementsUnlocked[a.id];
          return (
            <div key={a.id} className={`card ${unlockedAt ? '' : 'text-muted'}`}>
              <div className="row-between">
                <span className="font-bold">{t(a.titleKey)}</span>
                <span className="text-xs text-muted">{unlockedAt ? unlockedAt.slice(0, 10) : t('room.achievements.locked')}</span>
              </div>
              <div className="text-sm text-muted">{t(a.descriptionKey)}</div>
            </div>
          );
        })}
      </div>
    </AppScaffold>
  );
}
