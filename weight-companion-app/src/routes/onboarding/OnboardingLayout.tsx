import type { ReactNode } from 'react';
import { useNavigate } from 'react-router-dom';
import { AppScaffold, TopAppBar } from '../../components/layout';
import { StepProgress } from '../../components/forms';
import { CatPawIcon } from '../../components/icons';
import { useI18n } from '../../i18n';

const STEP_ORDER = ['language', 'welcome', 'age', 'safety', 'mode', 'goal', 'current-state', 'target', 'duration', 'cat-style', 'notifications', 'summary'];

export function OnboardingLayout({ step, title, children, showBack = true }: { step: string; title: string; children: ReactNode; showBack?: boolean }) {
  const navigate = useNavigate();
  const { t } = useI18n();
  const idx = STEP_ORDER.indexOf(step);
  return (
    <AppScaffold showNav={false} fullFlow>
      <TopAppBar title={t('app.name')} onBack={showBack && idx > 0 ? () => navigate(-1) : undefined} />
      <div style={{ margin: '8px 0 10px' }}>
        <StepProgress current={idx + 1} total={STEP_ORDER.length} />
      </div>
      <div className="onboarding-visual-anchor" aria-hidden="true">
        <CatPawIcon className="onboarding-visual-anchor__icon" />
      </div>
      <h1 className="onboarding-question text-xl font-bold">{title}</h1>
      <div className="stack onboarding-stack">{children}</div>
    </AppScaffold>
  );
}
