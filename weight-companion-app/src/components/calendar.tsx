import type { DailyStatus } from '../types';
import './components.css';

const STATUS_GLYPH: Record<DailyStatus, string> = {
  full: '●', basic: '◐', participated: '·', rest: '—', recovery: '♡', unrecorded: '', paused: '‖',
};
const STATUS_COLOR: Record<DailyStatus, string> = {
  full: 'var(--color-primary)', basic: 'var(--color-accent)', participated: 'var(--color-warning)',
  rest: 'var(--color-accent)', recovery: 'var(--color-warning)', unrecorded: 'var(--color-text-muted)', paused: 'var(--color-text-muted)',
};

export function CalendarDayCell({
  day, status, isToday, isMilestone, isCycle, otherMonth, ariaLabel, onClick,
}: {
  day: number; status?: DailyStatus; isToday?: boolean; isMilestone?: boolean; isCycle?: boolean; otherMonth?: boolean; ariaLabel: string; onClick?: () => void;
}) {
  return (
    <button
      type="button"
      className={`calendar-day-cell ${otherMonth ? 'calendar-day-cell--other-month' : ''}`}
      aria-current={isToday ? 'date' : undefined}
      aria-label={ariaLabel}
      onClick={onClick}
    >
      {isMilestone && <span style={{ position: 'absolute', top: 2, right: 4, fontSize: 9 }} aria-hidden="true">★</span>}
      <span>{day}</span>
      <span className="row" style={{ gap: 2, minHeight: 8 }}>
        {status && <span style={{ color: STATUS_COLOR[status], fontSize: 10, lineHeight: 1 }} aria-hidden="true">{STATUS_GLYPH[status]}</span>}
        {isCycle && <span style={{ color: 'var(--color-danger)', fontSize: 8 }} aria-hidden="true">●</span>}
      </span>
    </button>
  );
}
