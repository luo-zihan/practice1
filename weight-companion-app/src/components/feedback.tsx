import type { ReactNode } from 'react';
import { useI18n } from '../i18n';
import type { DailyStatus } from '../types';
import { PrimaryButton, SecondaryButton } from './buttons';
import './components.css';

const STATUS_COLOR: Record<DailyStatus, string> = {
  full: 'var(--color-primary)',
  basic: 'var(--color-accent)',
  participated: 'var(--color-warning)',
  rest: 'var(--color-accent)',
  recovery: 'var(--color-warning)',
  unrecorded: 'var(--color-text-muted)',
  paused: 'var(--color-text-muted)',
};

export function StatusChip({ status, label }: { status: DailyStatus; label: string }) {
  return (
    <span className="status-chip" style={{ background: 'var(--color-bg-soft)', color: 'var(--color-text)' }}>
      <span className="status-chip__dot" style={{ background: STATUS_COLOR[status] }} />
      {label}
    </span>
  );
}

export function ProgressBar({ value, max, label }: { value: number; max: number; label?: string }) {
  const pct = max > 0 ? Math.min(100, Math.round((value / max) * 100)) : 0;
  return (
    <div>
      <div className="progress-bar" role="progressbar" aria-valuenow={pct} aria-valuemin={0} aria-valuemax={100} aria-label={label}>
        <div className="progress-bar__fill" style={{ width: `${pct}%` }} />
      </div>
    </div>
  );
}

export function EmptyState({ icon = '🌙', title, body, action }: { icon?: string; title: string; body?: string; action?: ReactNode }) {
  return (
    <div className="empty-state">
      <div style={{ fontSize: 32 }} aria-hidden="true">{icon}</div>
      <div className="font-bold">{title}</div>
      {body && <div className="text-sm">{body}</div>}
      {action}
    </div>
  );
}

export function ErrorState({ title, body, onRetry, retryLabel }: { title: string; body: string; onRetry?: () => void; retryLabel?: string }) {
  const { t } = useI18n();
  return (
    <div className="error-state">
      <div className="error-state__icon" aria-hidden="true">⚠️</div>
      <div className="font-bold">{title}</div>
      <div className="text-sm text-muted">{body}</div>
      {onRetry && <SecondaryButton onClick={onRetry} style={{ width: 'auto' }}>{retryLabel ?? t('common.retry')}</SecondaryButton>}
    </div>
  );
}

export function LoadingSkeleton({ height = 16, width = '100%' }: { height?: number; width?: string | number }) {
  return <div className="skeleton" style={{ height, width }} />;
}

export function BottomSheet({ open, onClose, children, title, overlayClassName }: { open: boolean; onClose: () => void; children: ReactNode; title?: string; overlayClassName?: string }) {
  if (!open) return null;
  return (
    <div className={`overlay ${overlayClassName ?? ''}`} role="presentation" onClick={onClose}>
      <div className="bottom-sheet" role="dialog" aria-modal="true" aria-label={title} onClick={(e) => e.stopPropagation()}>
        <div className="bottom-sheet__handle" />
        {title && <div className="font-bold text-lg" style={{ marginBottom: 10 }}>{title}</div>}
        {children}
      </div>
    </div>
  );
}

export function ConfirmDialog({
  open, title, body, confirmLabel, cancelLabel, onConfirm, onCancel, danger,
}: {
  open: boolean; title: string; body?: string; confirmLabel: string; cancelLabel: string;
  onConfirm: () => void; onCancel: () => void; danger?: boolean;
}) {
  if (!open) return null;
  return (
    <div className="overlay overlay--center" role="presentation" onClick={onCancel}>
      <div className="confirm-dialog" role="alertdialog" aria-modal="true" aria-label={title} onClick={(e) => e.stopPropagation()}>
        <div className="font-bold text-lg">{title}</div>
        {body && <div className="text-sm text-muted">{body}</div>}
        <div className="row">
          <SecondaryButton onClick={onCancel}>{cancelLabel}</SecondaryButton>
          {danger ? <DangerConfirmSlot onConfirm={onConfirm} label={confirmLabel} /> : <PrimaryButton onClick={onConfirm}>{confirmLabel}</PrimaryButton>}
        </div>
      </div>
    </div>
  );
}

function DangerConfirmSlot({ onConfirm, label }: { onConfirm: () => void; label: string }) {
  return <PrimaryButton onClick={onConfirm} style={{ background: 'var(--color-danger)' }}>{label}</PrimaryButton>;
}

export function SafetyAlert({ title, body, actions }: { title: string; body: string; actions?: ReactNode }) {
  return (
    <div className="safety-alert" role="alert">
      <div className="safety-alert__title">⚠ {title}</div>
      <div className="text-sm">{body}</div>
      {actions}
    </div>
  );
}

export function RewardSummary({ amount }: { amount: number }) {
  return (
    <div className="reward-summary">
      <span aria-hidden="true">✨</span>
      <span>+{amount}</span>
    </div>
  );
}

export function SavedToast({ message }: { message: string | null }) {
  if (!message) return null;
  return (
    <div className="saved-toast" role="status" aria-live="polite">
      {message}
    </div>
  );
}
