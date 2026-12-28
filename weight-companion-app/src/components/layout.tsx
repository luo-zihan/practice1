import type { ReactNode } from 'react';
import { useEffect, useRef } from 'react';
import { NavLink, useLocation, useNavigate } from 'react-router-dom';
import { useI18n } from '../i18n';
import { BackIcon, CalendarIcon, HomeIcon, InsightsIcon, MeIcon, RoomIcon } from './icons';
import './components.css';

export function AppScaffold({ children, showNav = true, fullFlow = false }: { children: ReactNode; showNav?: boolean; fullFlow?: boolean }) {
  const location = useLocation();
  const screenRef = useRef<HTMLDivElement>(null);

  // .screen 是內部捲動容器(不是 window),頁面/分頁切換時明確把它捲回頂部,
  // 避免停留在上一頁離開時的捲動位置造成「裁切」的錯覺
  useEffect(() => {
    screenRef.current?.scrollTo({ top: 0, left: 0, behavior: 'auto' });
  }, [location.pathname]);

  return (
    <div className="app-shell">
      <div ref={screenRef} className={fullFlow ? 'screen screen--fullflow' : 'screen'}>{children}</div>
      {showNav && !fullFlow && <BottomNavigation />}
    </div>
  );
}

export function TopAppBar({ title, onBack, right }: { title: string; onBack?: () => void; right?: ReactNode }) {
  const navigate = useNavigate();
  const { t } = useI18n();
  return (
    <div className="top-bar">
      {onBack !== undefined && (
        <button className="top-bar__back" aria-label={t('common.back')} onClick={onBack ?? (() => navigate(-1))}>
          <BackIcon className="bottom-nav__icon" />
        </button>
      )}
      <div className="top-bar__title">{title}</div>
      {right}
    </div>
  );
}

const NAV_ITEMS = [
  { to: '/home', key: 'nav.home', Icon: HomeIcon },
  { to: '/calendar', key: 'nav.calendar', Icon: CalendarIcon },
  { to: '/insights', key: 'nav.insights', Icon: InsightsIcon },
  { to: '/room', key: 'nav.room', Icon: RoomIcon },
  { to: '/me', key: 'nav.me', Icon: MeIcon },
];

export function BottomNavigation() {
  const { t } = useI18n();
  return (
    <nav className="bottom-nav" aria-label={t('app.name')}>
      {NAV_ITEMS.map(({ to, key, Icon }) => (
        <NavLink
          key={to}
          to={to}
          className="bottom-nav__item"
          aria-label={t(key)}
        >
          <Icon className="bottom-nav__icon" ariaLabel={t(key)} />
          <span>{t(key)}</span>
          <span className="bottom-nav__dot" />
        </NavLink>
      ))}
    </nav>
  );
}
