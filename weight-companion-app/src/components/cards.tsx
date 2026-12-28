import type { ReactNode } from 'react';
import { useState } from 'react';
import { useI18n } from '../i18n';
import type { DailyTaskInstance, StageDefinition, TaskTemplate } from '../types';
import { PrimaryButton } from './buttons';
import { MoreIcon } from './icons';
import { CatImage, CatWithAccessory } from './CatImage';
import { AssetImage } from './AssetImage';
import type { CatMood, CatAccessoryPlacementKey } from '../data/catAssets';
import { classifyAdultBMI } from '../utils/bmi';
import './components.css';

/**
 * accessoryPlacement 未提供時完全維持原本行為(純 CatImage,不疊 overlay)——目前只有小黑頁
 * (CatPage)會傳入 accessoryPlacement="catPage" 顯示目前穿戴的配件,首頁陪伴卡等其餘呼叫端
 * 不受影響。accessoryId 需搭配 accessoryPlacement 一起提供才會顯示 overlay。
 */
export function CatCompanionCard({
  message, onTap, mood = 'idle', size = 'compact', safety = false, accessoryId, accessoryPlacement,
}: {
  message: string; onTap?: () => void; mood?: CatMood; size?: 'compact' | 'hero'; safety?: boolean;
  accessoryId?: string | null; accessoryPlacement?: CatAccessoryPlacementKey;
}) {
  return (
    <button
      type="button"
      className={`cat-card ${size === 'hero' ? 'cat-card--hero' : ''} ${safety ? 'cat-card--safety' : ''}`}
      onClick={onTap}
      style={{ width: '100%', textAlign: 'left', border: '1px solid var(--color-border)' }}
    >
      <span className={`cat-card__avatar ${size === 'hero' ? 'cat-card__avatar--hero' : ''}`}>
        {accessoryPlacement ? (
          <CatWithAccessory mood={mood} accessoryId={accessoryId ?? null} placement={accessoryPlacement} className="cat-card__avatar-img" />
        ) : (
          <CatImage mood={mood} className="cat-card__avatar-img" />
        )}
      </span>
      <span className="cat-card__bubble grow">{message}</span>
    </button>
  );
}

export function ChallengeProgressCard({ stages, currentDay, durationDays }: { stages: StageDefinition[]; currentDay: number; durationDays: number }) {
  const { t } = useI18n();
  return (
    <div className="card progress-card">
      <div className="row-between">
        <span className="font-bold">{t('home.progress.title')}</span>
        <span className="text-sm text-muted">{currentDay} / {durationDays}</span>
      </div>
      <div className="stage-track" role="img" aria-label={`${t('home.progress.title')} ${currentDay}/${durationDays}`}>
        {stages.map((s) => {
          const isActive = currentDay >= s.startDay && currentDay <= s.endDay;
          const isDone = currentDay > s.endDay;
          return <div key={s.key} className={`stage-track__seg ${isDone ? 'stage-track__seg--done' : ''} ${isActive ? 'stage-track__seg--active' : ''}`} title={t(`stage.${s.key}`)} />;
        })}
      </div>
      <div className="text-xs text-muted" style={{ marginTop: 6 }}>
        {stages.map((s) => t(`stage.${s.key}`)).join(' · ')}
      </div>
    </div>
  );
}

export function TaskProgress({ progress, target }: { progress: number; target: number }) {
  return <span className="text-xs text-muted">{Math.min(progress, target)}/{target}</span>;
}

export function TaskCard({
  task, template, onComplete, onMore,
}: {
  task: DailyTaskInstance;
  template: TaskTemplate;
  /** 不傳(undefined)代表這個任務只能靠紀錄自動完成,不提供可點擊的完成按鈕 */
  onComplete?: () => void;
  onMore: () => void;
}) {
  const { t } = useI18n();
  const isDone = task.status === 'completed';
  return (
    <div className={`task-card ${isDone ? 'task-card--completed' : ''}`}>
      <div className="task-card__top">
        <div className="grow">
          <div className="task-card__meta">
            <span>{t(`task.role.${task.role}`)}</span>
            <span>·</span>
            <span>{task.difficulty}</span>
            <span>·</span>
            <span>{template.estimatedMinutes}{t('common.minutes')}</span>
          </div>
          <div className="task-card__title">{t(template.titleKey)}</div>
          <div className="text-sm text-muted">{t(template.descriptionKey)}</div>
        </div>
        <button className="task-card__more" aria-label={t('common.more')} onClick={onMore}>
          <MoreIcon className="bottom-nav__icon" />
        </button>
      </div>
      <div className="row-between">
        <TaskProgress progress={task.progress} target={task.completionTarget} />
        <span className="text-xs" style={{ color: 'var(--color-token)' }}>✨ {task.rewardAmount}</span>
      </div>
      {isDone ? (
        <div className="task-card__actions">
          <PrimaryButton disabled style={{ minHeight: 44 }}>{t('task.completed')}</PrimaryButton>
        </div>
      ) : onComplete && (
        <div className="task-card__actions">
          <PrimaryButton onClick={onComplete} style={{ minHeight: 44 }}>
            {template.completionType === 'navigate' ? t('task.goTo') : t('task.viaRecord')}
          </PrimaryButton>
        </div>
      )}
    </div>
  );
}

export function DailySummaryCard({ children }: { children: ReactNode }) {
  const { t } = useI18n();
  return (
    <div className="card">
      <div className="font-bold" style={{ marginBottom: 8 }}>{t('home.summary.title')}</div>
      <div className="stack">{children}</div>
    </div>
  );
}

export function WeeklyParticipationCard({ days }: { days: { date: string; label: string; active: boolean }[] }) {
  const { t } = useI18n();
  return (
    <div className="card">
      <div className="font-bold" style={{ marginBottom: 10 }}>{t('home.weeklyParticipation.title')}</div>
      <div className="row" style={{ justifyContent: 'space-between' }}>
        {days.map((d) => (
          <div key={d.date} className="stack" style={{ alignItems: 'center', gap: 4 }}>
            <span className="text-xs text-muted">{d.label}</span>
            <span className="status-chip__dot" style={{ background: d.active ? 'var(--color-primary)' : 'var(--color-border)', width: 10, height: 10 }} />
          </div>
        ))}
      </div>
    </div>
  );
}

/** info 有給值時右上角出現 ⓘ,點擊才展開一行說明,不長期佔用卡片空間 */
export function MetricCard({
  label, value, sub, info,
}: { label: string; value: string; sub?: string; info?: string }) {
  const { t } = useI18n();
  const [infoOpen, setInfoOpen] = useState(false);
  return (
    <div className="metric-card">
      <div className="row-between" style={{ alignItems: 'flex-start', gap: 4 }}>
        <div className="metric-card__value">{value}</div>
        {info && (
          <button
            type="button"
            className="metric-card__info-btn"
            aria-label={`${label} ${t('insights.metric.info')}`}
            aria-expanded={infoOpen}
            onClick={() => setInfoOpen((o) => !o)}
          >
            ⓘ
          </button>
        )}
      </div>
      <div className="metric-card__label">{label}</div>
      {sub && <div className="text-xs text-muted">{sub}</div>}
      {info && infoOpen && <div className="text-xs text-muted metric-card__info">{info}</div>}
    </div>
  );
}

export function AssociationCard({
  titleKey, fact, pattern, limitation, suggestion,
}: { titleKey: string; fact: string; pattern: string; limitation: string; suggestion: string }) {
  const { t } = useI18n();
  return (
    <div className="association-card">
      <div className="row-between">
        <div className="font-bold">{t(titleKey)}</div>
      </div>
      <div>
        <div className="association-card__section-label">{t('insights.association.fact')}</div>
        <div className="association-card__body">{fact}</div>
      </div>
      <div>
        <div className="association-card__section-label">{t('insights.association.pattern')}</div>
        <div className="association-card__body">{pattern}</div>
      </div>
      <div>
        <div className="association-card__section-label">{t('insights.association.limitation')}</div>
        <div className="association-card__body text-muted">{limitation}</div>
      </div>
      <div>
        <div className="association-card__section-label">{t('insights.association.suggestion')}</div>
        <div className="association-card__body">{suggestion}</div>
      </div>
    </div>
  );
}

export function AssetCard({ assetId, name }: { assetId: string; name: string }) {
  return (
    <div className="asset-card">
      <AssetImage assetId={assetId} className="asset-card__visual" usePreviewScale />
      <span className="text-xs">{name}</span>
    </div>
  );
}

/**
 * BMI 顯示元件:數值一律搭配文字體位(不只靠顏色),分類永遠透過 classifyAdultBMI 取得,
 * 不在元件內另外judge範圍。無足夠資料時中性提示,供 onboarding/摘要/我的/體重紀錄共用。
 */
export function BmiSummary({ bmi, heightCm, weightKg }: { bmi: number | null; heightCm?: number; weightKg?: number }) {
  const { t } = useI18n();
  const status = bmi != null ? classifyAdultBMI(bmi) : null;
  const missingHeightOnly = bmi == null && heightCm == null && weightKg != null;
  return (
    <div className="card stack">
      <div className="row-between">
        <span className="text-sm text-muted">{t('bmi.title')}</span>
        <span className="font-bold">
          {bmi != null ? t('bmi.valueApprox', { value: bmi.toFixed(1) }) : t(missingHeightOnly ? 'bmi.missingHeight' : 'bmi.insufficientData')}
        </span>
      </div>
      {status && (
        <div className="row-between text-sm">
          <span className="text-muted">{t('bmi.current.statusLabel')}</span>
          <span className="font-bold">{t(`bmi.status.${status}`)}</span>
        </div>
      )}
      {bmi != null && heightCm != null && weightKg != null && (
        <div className="text-xs text-muted">{t('bmi.current.usedValues', { height: heightCm.toFixed(0), weight: weightKg.toFixed(1) })}</div>
      )}
      {bmi != null && <div className="text-xs text-muted">{t('bmi.disclaimer')}</div>}
    </div>
  );
}

export function CollapsibleSection({
  title, meta, defaultOpen = true, children,
}: { title: string; meta?: ReactNode; defaultOpen?: boolean; children: ReactNode }) {
  const [open, setOpen] = useState(defaultOpen);
  return (
    <div className="collapsible-section">
      <button type="button" className="collapsible-section__header" aria-expanded={open} onClick={() => setOpen((o) => !o)}>
        <span className="font-bold">{title}</span>
        <span className="row" style={{ gap: 8 }}>
          {meta}
          <span className={`collapsible-section__chevron ${open ? 'collapsible-section__chevron--open' : ''}`} aria-hidden="true">›</span>
        </span>
      </button>
      {open && <div className="collapsible-section__body stack">{children}</div>}
    </div>
  );
}

export function ShopItemCard({
  assetId, name, price, owned, onBuy,
}: { assetId: string; name: string; price: number; owned: boolean; onBuy: () => void }) {
  const { t } = useI18n();
  return (
    <div className="shop-item-card">
      <AssetImage assetId={assetId} className="shop-item-card__visual" usePreviewScale />
      <span className="shop-item-card__name">{name}</span>
      <span className="shop-item-card__price"><span aria-hidden="true">✨</span> {price}</span>
      <PrimaryButton className="shop-item-card__buy" onClick={onBuy} disabled={owned}>
        {owned ? t('room.shop.owned') : t('room.shop.buy')}
      </PrimaryButton>
    </div>
  );
}
