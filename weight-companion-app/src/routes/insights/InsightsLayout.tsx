import type { ReactNode } from 'react';
import { NavLink } from 'react-router-dom';
import { AppScaffold, TopAppBar } from '../../components/layout';
import { useI18n } from '../../i18n';

const TABS = [
  { to: '/insights', key: 'insights.overview' },
  { to: '/insights/habits', key: 'insights.habits' },
  { to: '/insights/body', key: 'insights.body' },
  { to: '/insights/associations', key: 'insights.associations' },
  { to: '/insights/reports', key: 'insights.reports' },
];

export function InsightsLayout({ children }: { children: ReactNode }) {
  const { t } = useI18n();
  return (
    <AppScaffold>
      <TopAppBar title={t('nav.insights')} />
      <div className="row wrap" style={{ marginBottom: 12, gap: 6 }}>
        {TABS.map((tab) => (
          <NavLink
            key={tab.to}
            to={tab.to}
            end={tab.to === '/insights'}
            className={({ isActive }) => `btn btn-sm ${isActive ? 'btn-primary' : 'btn-secondary'}`}
            style={{ width: 'auto' }}
          >
            {t(tab.key)}
          </NavLink>
        ))}
      </div>
      <div className="stack">{children}</div>
    </AppScaffold>
  );
}
